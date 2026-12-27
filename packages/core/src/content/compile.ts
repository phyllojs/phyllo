import { basename, dirname, extname, relative, resolve, sep } from 'node:path';

import { compile } from '@mdx-js/mdx';
import { file, YAML } from 'bun';
import type { Element, Nodes, Root as HastRoot } from 'hast';
import type { Root as MdastRoot } from 'mdast';
import type { ContentPage, Frontmatter, SearchDocument } from 'phyllo';
import rehypeRaw from 'rehype-raw';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMdxFrontmatter from 'remark-mdx-frontmatter';

import { assertInputOutsideOutdir, type Project } from '../config/project';
import { fileUrl } from '../routing/routes';
import { resolvePath } from '../utils/fs';
import { isWithin, mediaPath } from '../utils/path';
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

/** 只遍历 Markdown 解析出的链接和图片，此时原始 HTML 和 MDX JSX 仍是独立节点。 */
function* contentLinks(node: Nodes): Iterable<Element> {
  if (
    node.type === 'element' &&
    (node.tagName === 'a' || node.tagName === 'img')
  ) {
    yield node;
  }

  if ('children' in node) {
    for (const child of node.children) {
      yield* contentLinks(child);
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
  /** 按源文件路径记录引用的附件，供发布和开发监听共用。 */
  assets: Map<string, { target: string; content: Blob }>;
  /** 本地搜索索引文档。 */
  search: SearchDocument[];
  /** 开发时延迟到正文模块加载时抛出的编译错误。 */
  error?: Error;
}

/**
 * 编译过程中收集到的页面信息。
 */
type ContentAnalysis = ReturnType<typeof analyzeDocument> & {
  /** 页面 frontmatter。 */
  frontmatter: Frontmatter & { title?: string; description?: string };
};

/** 开发时缓存正文、相对文章链接和编译结果。 */
interface CachedContent {
  source: string;
  links: Set<string>;
  result: CompiledContent;
}

/** 每轮开发构建只保留实际编译或复用的正文。 */
export type ContentCache = Map<string, CachedContent>;

/** 插件可能依赖外部状态，不跨构建复用其结果。 */
export function canReuseContent(previous: Project, project: Project) {
  const before = previous.config;
  const { config } = project;

  return (
    previous.content === project.content &&
    previous.outdir === project.outdir &&
    before.title === config.title &&
    before.search === config.search &&
    before.markdown.highlight === config.markdown.highlight &&
    [before.markdown, config.markdown].every(
      ({ remarkPlugins, rehypePlugins }) =>
        remarkPlugins.length === 0 && rehypePlugins.length === 0,
    )
  );
}

/**
 * 按内容文件的逻辑路径创建编译器。
 *
 * @param project - 解析后的站点工程信息。
 * @param byFile - 本轮扫描确定的文章地址。
 * @param dev - 开发时复用的正文与监听的资源。
 * @param previous - 上一轮可复用的正文缓存。
 * @returns 按文件路径编译内容的函数。
 */
export function createCompiler(
  project: Project,
  byFile: ReadonlyMap<string, string>,
  dev?: { cache: ContentCache; files: Set<string> },
  previous?: ContentCache,
) {
  // 索引与两端打包共享本轮的编译结果，包括失败的正文。
  const results = new Map<string, Promise<CompiledContent>>();

  async function load(filename: string) {
    assertInputOutsideOutdir(project.outdir, await resolvePath(filename));

    const source = await file(filename).text();

    if (!dev) {
      return compileContent(project, filename, source, byFile);
    }
    const cached = previous?.get(filename);

    if (
      cached?.source === source &&
      !(await dependenciesChanged(project, byFile, cached))
    ) {
      dev.cache.set(filename, cached);

      for (const source of cached.result.assets.keys()) {
        dev.files.add(source);
      }

      return cached.result;
    }
    const links = new Set<string>();
    const result = await compileContent(project, filename, source, byFile, {
      links,
      files: dev.files,
    });

    if (result.error) {
      console.error(result.error.message);
    } else {
      dev.cache.set(filename, { source, links, result });
    }
    return result;
  }
  return (filename: string) => results.getOrInsertComputed(filename, load);
}

/** 文章移走后，原地址仍可由显式重定向提供。 */
function linkUrl(
  target: string,
  byFile: ReadonlyMap<string, string>,
  redirects: Record<string, string>,
) {
  const page = byFile.get(target);

  if (page !== undefined) {
    return page;
  }
  const url = pageUrl(target);

  return Object.hasOwn(redirects, url) ? url : undefined;
}

/** 文章链接只检查目标是否仍有效，资源文件还需要检查实际位置和内容。 */
async function dependenciesChanged(
  project: Project,
  byFile: ReadonlyMap<string, string>,
  { links, result }: CachedContent,
) {
  for (const target of links) {
    if (linkUrl(target, byFile, project.config.redirects) === undefined) {
      return true;
    }
  }

  for (const [source, { target }] of result.assets) {
    const asset = file(source);

    if (!(await asset.exists())) {
      return true;
    }
    assertInputOutsideOutdir(project.outdir, await resolvePath(source));

    if (mediaPath(source, await asset.arrayBuffer()) !== target) {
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

  for (const { target, content } of result.assets.values()) {
    files.set(target, content);
  }
  return result;
}

/**
 * 编译单个内容文件，生成页面信息、ESM 代码、静态资源和搜索文档。
 *
 * @param project - 解析后的站点工程信息。
 * @param filename - 内容文件的绝对路径。
 * @param source - 文件内容。
 * @param byFile - 本轮扫描确定的文章地址。
 * @param dev - 开发时记录相对文章链接和资源依赖。
 * @returns 编译结果。
 * @throws 静态构建中正文编译失败时抛出错误。
 */
export async function compileContent(
  project: Project,
  filename: string,
  source: string,
  byFile: ReadonlyMap<string, string> = new Map(),
  dev?: { links: Set<string>; files: Set<string> },
): Promise<CompiledContent> {
  const { content, config } = project;
  const filePath = relative(content, filename).split(sep).join('/');
  // 隐藏片段和主题中的 MDX 可以单独编译，不会加入页面索引。
  const url = byFile.get(filePath) ?? pageUrl(filePath);
  const format = extname(filename) === '.md' ? 'md' : 'mdx';
  const assets: CompiledContent['assets'] = new Map();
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

  async function collectAsset(source: string, link: string) {
    const cached = assets.get(source);

    if (cached) {
      return cached.target;
    }
    // Markdown 附件不在 Bun 的模块图中，缺失时也要监听，以便补回后重建。
    dev?.files.add(source);

    const asset = file(source);

    if (!(await asset.exists())) {
      throw new Error(`Cannot find asset: ${filePath}: ${link}`);
    }
    assertInputOutsideOutdir(project.outdir, await resolvePath(source));

    const bytes = await asset.arrayBuffer();
    const target = mediaPath(source, bytes);

    assets.set(source, {
      target,
      content: new Blob([bytes], { type: asset.type }),
    });

    return target;
  }

  async function rewriteLinks(tree: HastRoot) {
    for (const { tagName, properties } of contentLinks(tree)) {
      const key = tagName === 'a' ? 'href' : 'src';
      const link = properties[key];

      if (!link || /^(?:[a-z][a-z\d+.-]*:|[/#?])/i.test(link)) {
        continue;
      }
      const split = link.search(/[?#]/);
      const path = split < 0 ? link : link.slice(0, split);
      const suffix = split < 0 ? '' : link.slice(split);
      const decoded = decodeLink(path);

      if (decoded === undefined) {
        throw new Error(`Invalid content link: ${filePath}: ${link}`);
      }
      const source = resolve(dirname(filename), decoded);

      if (!isWithin(content, source)) {
        throw new Error(
          `Content link escapes the content directory: ${filePath}: ${link}`,
        );
      }

      if (/\.mdx?$/.test(source)) {
        const target = relative(content, source).split(sep).join('/');
        const href = linkUrl(target, byFile, config.redirects);

        if (href === undefined) {
          throw new Error(`Cannot find page: ${filePath}: ${link}`);
        }
        dev?.links.add(target);
        properties[key] = href + suffix;
      } else {
        properties[key] = fileUrl(await collectAsset(source, link)) + suffix;
      }
    }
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
      ],
      rehypePlugins: [
        // 引用已由 Markdown 转换器解析，未使用的定义不会生成链接。
        () => rewriteLinks,
        ...(format === 'md' ? [rehypeRaw] : []),
        ...(config.markdown.highlight ? [rehypeHighlight] : []),
        ...config.markdown.rehypePlugins,
        () => analyzeHtml,
      ],
    },
  ).catch((cause: unknown) => {
    const detail =
      cause instanceof Error && cause.name === 'Error'
        ? cause.message
        : String(cause);
    const error = new Error(`Failed to compile ${filePath}: ${detail}`, {
      cause,
    });

    if (!dev) {
      throw error;
    }
    return error;
  });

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

  if (result instanceof Error) {
    // 保留导航所需的页面信息，只有实际加载该模块的页面才会报错。
    return {
      page,
      error: result,
      code: [
        `throw new Error(${JSON.stringify(result.message)});`,
        'export default null;',
        format === 'mdx' ? 'export const frontmatter = {};' : '',
      ].join('\n'),
      assets: new Map(),
      search: [],
    };
  }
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
    search,
  };
}
