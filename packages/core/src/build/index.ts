import { realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import { Glob, ModuleGraph, resolveSync } from 'bun';
import { type Resources, withBase } from 'phyllo';

import {
  assertInputsOutsideOutdir,
  loadProject,
  MissingDirectoryError,
  type Project,
} from '../config/project';
import { type ContentLoader, indexContent, scanContent } from '../content';
import { canReuseContent, createCompiler } from '../content/compile';
import { contentPaths } from '../content/paths';
import { writeTypes } from '../content/types';
import { resolveRedirects } from '../routing/redirects';
import {
  fileUrl,
  isReservedUrl,
  resolveRoutes,
  type RouteTable,
} from '../routing/routes';
import { renderRedirect, type RenderRuntime } from '../runtime';
import { bundle, configInputs, importBundle } from '../utils/module';
import { findPackageRoot, isWithin, pathsOverlap } from '../utils/path';
import { writeEntries } from './entries';
import { assertOutputPaths, writeOutput } from './output';
import { contentPlugin } from './plugin';

/**
 * 静态构建的结果。
 */
export interface BuildResult {
  /** 输出目录的绝对路径。 */
  outdir: string;
  /** 生成的页面数量，不包含跳转页。 */
  pages: number;
  /** 写入的全部文件路径，相对于输出目录。 */
  files: string[];
}

/**
 * 一次站点构建的内存结果，构建与开发服务器共用。
 */
export interface SiteBuild
  extends
    RouteTable,
    RenderRuntime,
    Pick<ContentLoader, 'project' | 'files' | 'devInputs'> {
  /** 静态文件的输出路径到源文件绝对路径的映射。 */
  staticFiles: ReadonlyMap<string, string>;
  /** 来源地址到最终目标地址的映射。 */
  redirects: Map<string, string>;
}

/**
 * 已解析的构建来源，供开发服务在编译前更新监听范围。
 */
export interface BuildSources {
  /** 已解析的站点工程信息。 */
  project: Project;
  /** 真实目录到内容逻辑目录的映射。 */
  directories: ReadonlyMap<string, string>;
  /** 静态文件的输出前缀到真实源目录的映射。 */
  staticDirectories: ReadonlyMap<string, string>;
  /** 主题入口所在的真实包目录。 */
  themeRoot: string;
}

/**
 * 站点构建选项。
 */
interface BuildOptions {
  /** 生成开发模式入口，由 Bun.serve 提供客户端代码，按请求渲染页面。 */
  development?: boolean;
  /** 开发时复用上次构建中仍然有效的正文。 */
  previous?: SiteBuild;
  /**
   * 构建来源解析完成、内容编译开始前的回调。
   *
   * 开发监听用它在本轮构建失败时仍能保持最新的来源范围。
   */
  onSources?: (sources: BuildSources) => void;
}

/**
 * 解析主题包入口，缺少时给出安装提示。
 *
 * @param project - 解析后的站点工程信息。
 * @returns 主题入口的绝对路径。
 * @throws 主题无法解析时抛出错误。
 */
function resolveTheme(project: Project): string {
  try {
    return resolveSync(project.config.theme, project.root);
  } catch {
    throw new Error(
      `Cannot resolve theme "${project.config.theme}". Install it in the site's package.json.`,
    );
  }
}

/**
 * 解析静态文件的来源，只有默认的 public 目录可以省略。
 * 开发服务在内容编译前监听这些目录，构建失败后仍能收到文件变化。
 */
function resolveStaticDirectories({ root, config, outdir, workDir }: Project) {
  const directories = new Map<string, string>();

  for (const [prefix, source] of Object.entries({
    '/': 'public',
    ...config.static,
  })) {
    const path = resolve(root, source);
    const status = statSync(path, { throwIfNoEntry: false });

    if (!status && prefix === '/') {
      continue;
    }

    if (!status?.isDirectory()) {
      throw new MissingDirectoryError('Static', path);
    }
    const directory = realpathSync(path);

    if (pathsOverlap(directory, outdir) || pathsOverlap(directory, workDir)) {
      throw new Error(
        `Static directory must not overlap outdir or .phyllo: ${directory}`,
      );
    }
    directories.set(decodeURIComponent(prefix).slice(1), directory);
  }
  return directories;
}

/** 扫描静态目录，检查文件与页面、重定向和其他静态文件的冲突。 */
export async function collectStaticFiles(
  staticDirectories: ReadonlyMap<string, string>,
  { routes, aliases }: RouteTable,
) {
  const files = new Map<string, string>();

  for (const [prefix, cwd] of staticDirectories) {
    for await (const path of new Glob('**/*').scan({ cwd, dot: true })) {
      const source = join(cwd, path);
      const target = prefix + path;
      const url = fileUrl(target);

      if (
        isReservedUrl(url) ||
        routes.has(url) ||
        aliases.has(url) ||
        files.has(target)
      ) {
        throw new Error(`Static file conflicts at ${url}: ${source}`);
      }
      files.set(target, source);
    }
  }
  assertOutputPaths(new Set([...routes.values(), ...files.keys()]));

  return files;
}

/**
 * 编译内容、打包主题并生成待写入的站点构建结果。
 *
 * @param directory - 站点根目录，默认为当前目录。
 * @param options - 构建选项。
 * @returns 站点构建结果。
 * @throws 主题无法解析、内容编译失败或代码构建失败时抛出错误。
 */
export async function createBuild(
  directory = '.',
  options: BuildOptions = {},
): Promise<SiteBuild> {
  const { development = false, previous } = options;
  using graph = new ModuleGraph();
  const project = await loadProject(graph, directory);
  const theme = realpathSync(resolveTheme(project));
  const themeRoot = findPackageRoot(dirname(theme));

  // 站点内的独立主题包与输出目录重叠时，清理输出会删除主题源码。
  if (isWithin(project.outdir, theme)) {
    throw new Error('outdir must not contain the theme source.');
  }

  if (
    themeRoot !== project.root &&
    isWithin(project.root, themeRoot) &&
    pathsOverlap(project.outdir, themeRoot)
  ) {
    throw new Error('outdir must not overlap the theme package.');
  }
  const entryDir = join(project.workDir, development ? 'dev' : 'build');
  const { files: contentFiles, directories } = await scanContent(
    project.content,
  );

  // 输出目录与真实内容来源重叠时，清理输出会删除内容源文件。
  for (const realDir of directories.keys()) {
    if (pathsOverlap(project.outdir, realDir)) {
      throw new Error('outdir must not overlap content sources.');
    }
  }

  const staticDirectories = resolveStaticDirectories(project);

  options.onSources?.({ project, directories, staticDirectories, themeRoot });

  const paths = contentPaths(contentFiles);
  const redirects = resolveRedirects(project.config.redirects, paths.routes);
  const table = resolveRoutes(paths.routes, redirects.keys());
  const staticFiles = await collectStaticFiles(staticDirectories, table);
  const files = new Map<string, Blob | string>();
  const devInputs: ContentLoader['devInputs'] = development
    ? { files: new Set(), content: new Map(), cache: new Map() }
    : undefined;
  const previousCache =
    devInputs && previous && canReuseContent(previous.project, project)
      ? previous.devInputs?.cache
      : undefined;
  const loader = {
    project,
    compile: createCompiler(project, paths.byFile, devInputs, previousCache),
    files,
    directories,
    devInputs,
  };
  const index = await indexContent(paths, loader);

  await writeTypes(project, paths);

  const { client, server } = await writeEntries(project, index, entryDir);
  const assetDir = '_phyllo/';
  const buildOptions = {
    publicPath: project.config.base + assetDir,
    naming: '[name]-[hash].[ext]',
    plugins: [contentPlugin(loader)],
    define: {
      'process.env.NODE_ENV': JSON.stringify(
        development ? 'development' : 'production',
      ),
    },
  };
  // 浏览器条件导出可能引入独立的正文和图片，开发时也需要两端的实际依赖。
  const bundles = [
    bundle({
      ...buildOptions,
      entrypoints: [client],
      target: 'browser',
      splitting: true,
      minify: !development,
    }),
    bundle({
      ...buildOptions,
      entrypoints: [server],
      target: 'bun',
      // 普通样式只在浏览器打包，CSS Modules 的类名参与服务端渲染。
      loader: { '.css': 'empty', '.module.css': 'css' },
    }),
  ] as const;
  const [browserBundle, serverBundle] = await Promise.all(bundles).catch(
    async error => {
      // 一端失败时，另一端的正文插件可能仍在导入模块。
      await Promise.allSettled(bundles);

      throw error;
    },
  );

  // 等正文编译结束后再收集，包含 Markdown 插件执行期间导入的模块。
  const inputs = new Set([
    ...configInputs(graph),
    ...serverBundle.inputs,
    ...browserBundle.inputs,
  ]);

  await assertInputsOutsideOutdir(project.outdir, inputs);

  if (devInputs) {
    devInputs.files = devInputs.files.union(inputs);
  }

  for (const output of serverBundle.outputs) {
    if (output.loader === 'file') {
      files.set(assetDir + basename(output.path), output);
    }
  }
  const { render } = await importBundle<RenderRuntime>(serverBundle.entry);

  if (!development) {
    const { entry, cssBundle, outputs } = browserBundle;
    const style = cssBundle && basename(cssBundle);

    // 入口样式已包含动态导入的页面样式，独立文件按原样发布。
    for (const output of outputs) {
      const name = basename(output.path);

      if (
        output.kind !== 'asset' ||
        output.loader === 'file' ||
        name === style
      ) {
        files.set(assetDir + name, output);
      }
    }
    const resources: Resources = {
      styles: style ? [buildOptions.publicPath + style] : [],
      scripts: [buildOptions.publicPath + basename(entry.path)],
      head: project.config.head,
    };

    for (const [path, filename] of table.routes) {
      const destination = redirects.get(path);

      if (destination !== undefined) {
        files.set(
          filename,
          renderRedirect(withBase(project.config.base, destination)),
        );

        continue;
      }
      files.set(filename, await render(path, resources));
    }
  }

  return {
    ...table,
    project,
    files,
    devInputs,
    staticFiles,
    redirects,
    render,
  };
}

/** 构建静态站点并在所有产物写入成功后替换输出目录。 */
export async function build(directory = '.'): Promise<BuildResult> {
  const result = await createBuild(directory);
  const { outdir } = result.project;
  const files = await writeOutput(outdir, result.staticFiles, result.files);

  return {
    outdir,
    // 重定向来源只生成跳转页，不计入页面数。
    pages: result.routes.size - result.redirects.size,
    files,
  };
}
