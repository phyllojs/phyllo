import { file, hash, YAML } from 'bun';
import { basename, dirname, extname, relative, resolve, sep } from 'node:path';

import { compile } from '@mdx-js/mdx';
import type { Root as HastRoot } from 'hast';
import type { Nodes, Root as MdastRoot } from 'mdast';
import type { ContentPage, Frontmatter, SearchDocument } from 'phyllo';
import rehypeRaw from 'rehype-raw';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMdxFrontmatter from 'remark-mdx-frontmatter';

import { type Project, assertInputOutsideOutdir } from '../config/project';
import { resolvePath } from '../utils/fs';
import { isWithin } from '../utils/path';

import { analyzeDocument } from './document';
import { rehypeHighlight } from './highlight';
import { pageUrl } from './paths';

/**
 * 解码内容链接中的路径。
 *
 * @param value - 链接中未经解码的路径。
 * @returns 解码后的路径，编码不合法时为 `undefined`。
 */
function decodeLink(value: string): string | undefined {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

/**
 * 深度优先遍历语法树。
 *
 * @param node - 当前节点。
 * @param visit - 每个节点执行的回调。
 */
async function walk(
  node: Nodes,
  visit: (node: Nodes) => Promise<void>,
): Promise<void> {
  await visit(node);

  if ('children' in node) {
    for (const child of node.children) {
      await walk(child, visit);
    }
  }
}

/**
 * 单个内容文件的编译结果。
 */
export interface CompiledContent {
  /** 页面信息。 */
  page: ContentPage;
  /** 编译后的 ESM 代码。 */
  code: string;
  /** 引用到的静态资源，键为输出路径。 */
  assets: Map<string, Blob>;
  dependencies: Map<string, string>;
  /** 本地搜索索引文档。 */
  search: SearchDocument[];
}

/**
 * 编译过程中收集到的页面信息。
 */
type ContentAnalysis = ReturnType<typeof analyzeDocument> & {
  /** 页面 frontmatter。 */
  frontmatter: Frontmatter & { title?: string; description?: string };
};

/**
 * 根据配置创建编译器，内容索引和 Bun 热更新共用这个实例。
 *
 * @param project - 解析后的站点工程信息。
 * @returns 按文件路径编译内容的函数，源文件和引用的资源都不变时复用上次结果。
 */
export function createCompiler(project: Project) {
  const cache = new Map<
    string,
    {
      source: string;
      dependencies: Map<string, string>;
      result: Promise<CompiledContent>;
    }
  >();
  const compiler = async (filename: string): Promise<CompiledContent> => {
    const source = await file(filename).text();

    assertInputOutsideOutdir(project.outdir, await resolvePath(filename));

    const previous = cache.get(filename);

    if (
      previous?.source === source &&
      !(await dependenciesChanged(project, previous.dependencies))
    ) {
      return previous.result;
    }
    const dependencies = new Map<string, string>();
    const result = compileContent(project, filename, source, dependencies);

    cache.set(filename, { source, dependencies, result });

    try {
      return await result;
    } catch (error) {
      if (cache.get(filename)?.result === result) {
        cache.delete(filename);
      }
      throw error;
    }
  };

  return compiler;
}

/**
 * 判断缓存记录的资源引用是否发生变化。
 *
 * 资源记录保存引用的逻辑路径；检查时重新解析当前真实目标，符号链接改指向后
 * 按新目标判断内容并执行输出目录校验，目标缺失或内容变化时重新编译。
 *
 * @param project - 解析后的站点工程信息。
 * @param dependencies - 资源引用路径到内容哈希的映射。
 * @returns 任一资源缺失或内容变化时为 `true`。
 * @throws 资源当前目标位于输出目录内时抛出错误。
 */
async function dependenciesChanged(
  project: Project,
  dependencies: Map<string, string>,
) {
  for (const [source, digest] of dependencies) {
    const asset = file(source);

    if (!(await asset.exists())) {
      return true;
    }
    assertInputOutsideOutdir(project.outdir, await resolvePath(source));

    if (hash(await asset.arrayBuffer()).toString(16) !== digest) {
      return true;
    }
  }
  return false;
}

/**
 * 编译内容文件，并把引用到的静态资源写入构建产物。
 *
 * @param filename - 内容文件的绝对路径。
 * @param compile - 内容编译器。
 * @param files - 收集构建产物的映射。
 * @returns 编译结果。
 */
export async function loadContent(
  filename: string,
  compile: ReturnType<typeof createCompiler>,
  files: Map<string, Blob | string>,
): Promise<CompiledContent> {
  const result = await compile(filename);

  for (const [path, asset] of result.assets) {
    files.set(path, asset);
  }
  return result;
}

/**
 * 编译单个内容文件，生成页面信息、ESM 代码、静态资源和搜索文档。
 *
 * @param project - 解析后的站点工程信息。
 * @param filename - 内容文件的绝对路径。
 * @param source - 文件内容。
 * @param dependencies - 收集引用资源的内容哈希，用于缓存失效判断。
 * @returns 编译结果。
 * @throws frontmatter 不合法、锚点重复或内容链接无效时抛出错误。
 */
export async function compileContent(
  project: Project,
  filename: string,
  source: string,
  dependencies: Map<string, string> = new Map(),
): Promise<CompiledContent> {
  const { content, config } = project;
  const filePath = relative(content, filename).split(sep).join('/');
  const url = pageUrl(filePath);
  const format = extname(filename) === '.md' ? 'md' : 'mdx';
  const assets = new Map<string, Blob>();
  const analysis: ContentAnalysis = {
    frontmatter: {},
    heading: '',
    hasContent: false,
    sections: [],
  };

  function parseFrontmatter(yaml: string) {
    const value = YAML.parse(yaml) ?? {};

    if (typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`Frontmatter must be an object: ${filePath}`);
    }
    const frontmatter = value as Frontmatter;

    for (const key of ['title', 'description'] as const) {
      const field = frontmatter[key];

      if (field !== undefined && typeof field !== 'string') {
        throw new Error(`Frontmatter ${key} must be a string: ${filePath}`);
      }
    }
    analysis.frontmatter = frontmatter;

    return frontmatter;
  }

  function readFrontmatter(tree: MdastRoot) {
    const yaml = tree.children.find(node => node.type === 'yaml');

    if (yaml) {
      parseFrontmatter(yaml.value);
    }
  }

  function analyze() {
    return async (tree: MdastRoot) => {
      await walk(tree, async node => {
        if (
          node.type !== 'link' &&
          node.type !== 'image' &&
          node.type !== 'definition'
        ) {
          return;
        }

        if (!node.url || /^(?:[a-z][a-z\d+.-]*:|[/#?])/i.test(node.url)) {
          return;
        }
        const split = node.url.search(/[?#]/);
        const path = split < 0 ? node.url : node.url.slice(0, split);
        const suffix = split < 0 ? '' : node.url.slice(split);
        const decoded = decodeLink(path);

        if (decoded === undefined) {
          throw new Error(`Invalid content link: ${filePath}: ${node.url}`);
        }
        const source = resolve(dirname(filename), decoded);

        if (!isWithin(content, source)) {
          throw new Error(
            `Content link escapes the content directory: ${filePath}: ${node.url}`,
          );
        }

        if (/\.mdx?$/.test(source)) {
          node.url =
            pageUrl(relative(content, source).split(sep).join('/')) + suffix;
        } else {
          const real = await resolvePath(source);
          const asset = file(source);

          if (!(await asset.exists())) {
            // 记录引用的逻辑路径，符号链接目标变化或恢复后可以重新编译。
            dependencies.set(source, '');

            throw new Error(`Cannot find asset: ${filePath}: ${node.url}`);
          }
          assertInputOutsideOutdir(project.outdir, real);

          const bytes = await asset.arrayBuffer();
          const digest = hash(bytes).toString(16);
          const target = `_phyllo/media/${digest}${extname(source)}`;

          dependencies.set(source, digest);
          assets.set(target, new Blob([bytes], { type: asset.type }));
          node.url = `/${target}${suffix}`;
        }
      });
    };
  }

  function analyzeHtml(tree: HastRoot) {
    Object.assign(
      analysis,
      analyzeDocument(tree, url, config.search),
    );
  }

  const result = await compile(
    { path: filename, value: source },
    {
      format,
      jsx: true,
      jsxImportSource: 'react',
      remarkPlugins: [
        remarkFrontmatter,
        remarkGfm,
        ...config.markdown.remarkPlugins,
        format === 'md'
          ? () => readFrontmatter
          : [
              remarkMdxFrontmatter,
              {
                default: analysis.frontmatter,
                parsers: { yaml: parseFrontmatter },
              },
            ],
        analyze,
      ],
      rehypePlugins: [
        ...(format === 'md' ? [rehypeRaw] : []),
        ...(config.markdown.highlight ? [rehypeHighlight] : []),
        ...config.markdown.rehypePlugins,
        () => analyzeHtml,
      ],
    },
  );

  const { frontmatter, heading, hasContent, sections } = analysis;
  const name = basename(filePath, extname(filePath));
  const title =
    frontmatter.title ??
    (heading || (name === 'index' ? (config.title ?? name) : name));
  const page: ContentPage = {
    url,
    filePath,
    title,
    description: frontmatter.description,
    frontmatter,
    hasContent,
  };

  const separator = filePath.lastIndexOf('/');
  const directory = separator < 0 ? '' : filePath.slice(0, separator);
  const search =
    config.search && hasContent
      ? sections.map(section => ({
          ...section,
          title,
          directory,
          text: section.heading
            ? section.text
            : [frontmatter.description, section.text]
                .filter(Boolean)
                .join(' '),
        }))
      : [];

  return {
    page,
    code: String(result),
    assets,
    dependencies,
    search,
  };
}
