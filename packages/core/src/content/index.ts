import { readdir, realpath, stat } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

import type { ContentPage, SearchDocument } from 'phyllo';

import type { Project } from '../config/project';

import { type CompiledContent, createCompiler } from './compile';
import { type ContentPaths, contentPaths, pageUrl } from './paths';

/**
 * 内容目录的索引结果。
 */
export interface ContentIndex {
  /** 全部内容页面。 */
  pages: ContentPage[];
  /** 需要作为页面入口打包的正文文件。 */
  entries: string[];
  /** 页面地址与内容目录。 */
  paths: ContentPaths;
  /** 本地搜索索引文档。 */
  search: SearchDocument[];
}

/**
 * 单个内容文件编译失败的信息。
 */
export interface ContentFailure {
  /** 相对于内容目录的文件路径。 */
  file: string;
  /** 文件对应的页面地址。 */
  url: string;
  /** 原始错误。 */
  error: unknown;
}

/**
 * 内容文件编译失败的聚合错误，保留每个文件的错误信息。
 */
export class ContentCompileError extends AggregateError {
  /** 按文件记录的失败信息。 */
  public readonly failures: readonly ContentFailure[];

  /**
   * @param failures - 按文件记录的失败信息。
   */
  constructor(failures: readonly ContentFailure[]) {
    const [first] = failures;

    if (!first) {
      throw new Error('ContentCompileError requires at least one failure.');
    }
    super(
      failures.map(failure => failure.error),
      `Failed to compile ${first.file}: ${
        first.error instanceof Error ? first.error.message : String(first.error)
      }`,
    );
    this.failures = failures;
  }
}

/**
 * 多个文件指向同一页面地址的冲突。
 */
export interface RouteConflict {
  /** 冲突的页面地址。 */
  url: string;
  /** 指向该地址的文件，按输入顺序排列。 */
  files: string[];
}

/**
 * 内容路由冲突错误。
 */
export class ContentRouteError extends Error {
  /** 冲突列表。 */
  public readonly conflicts: readonly RouteConflict[];

  /**
   * @param conflicts - 内容路由冲突。
   */
  constructor(conflicts: readonly RouteConflict[]) {
    super(
      conflicts
        .map(
          conflict =>
            `Duplicate content route ${conflict.url}: ${conflict.files.join(' and ')}`,
        )
        .join('\n'),
    );
    this.conflicts = conflicts;
  }
}

/**
 * 收集指向同一页面地址的文件，保留输入顺序。
 *
 * @param entries - 页面地址与源文件路径。
 * @returns 只有多个文件指向同一地址的冲突项。
 */
export function findRouteConflicts(
  entries: ReadonlyArray<{ url: string; file: string }>,
): RouteConflict[] {
  const seen = new Map<string, RouteConflict>();

  for (const { url, file } of entries) {
    const conflict = seen.get(url);

    if (conflict) {
      conflict.files.push(file);
    } else {
      seen.set(url, { url, files: [file] });
    }
  }
  return [...seen.values()].filter(conflict => conflict.files.length > 1);
}


/** 扫描与监听共用页面收录规则，隐藏的文件和目录只供导入。 */
export function pageFile(content: string, file: string) {
  if (!/\.mdx?$/.test(file)) {
    return;
  }
  const parts = relative(content, file).split(sep);

  if (!parts.some(part => part.startsWith('.'))) {
    return parts.join('/');
  }
}

/**
 * 一次遍历收集页面源文件和真实目录到逻辑目录的映射。
 * 隐藏目录中的片段仍可导入，但不生成页面。
 *
 * @param content - 内容根目录的真实路径。
 * @throws 同一真实目录对应多个逻辑路径时抛出错误。
 */
export async function scanContent(content: string) {
  const files: string[] = [];
  const directories = new Map([[content, content]]);

  function register(real: string, logical: string) {
    const existing = directories.get(real);

    if (existing !== undefined) {
      const display = (path: string) => relative(content, path) || '.';

      throw new Error(
        `Content directory is reachable through multiple paths: ${display(existing)} and ${display(logical)}. Remove one of the symbolic links.`,
      );
    }
    directories.set(real, logical);
  }

  // Map 迭代会继续访问新登记的目录，重复路径和回链在进入目录前就会报错。
  for (const [realDir, logicalDir] of directories) {
    const entries = await readdir(realDir, { withFileTypes: true });

    for (const entry of entries) {
      const logical = join(logicalDir, entry.name);

      if (entry.isDirectory()) {
        register(join(realDir, entry.name), logical);
      } else if (entry.isSymbolicLink()) {
        const source = join(realDir, entry.name);
        const target = await stat(source, { throwIfNoEntry: false });

        if (target?.isDirectory()) {
          register(await realpath(source), logical);
        }
      } else if (entry.isFile()) {
        const path = pageFile(content, logical);

        if (path) {
          files.push(path);
        }
      }
    }
  }
  return { files: files.sort(), directories };
}

/**
 * 取内容模块的逻辑文件路径。
 *
 * 模块路径保持真实位置；内容模块按最近的已映射祖先目录换算逻辑路径，未参与页面
 * 扫描的子目录（如以 `.` 开头的片段目录）同样覆盖，主题文件保持原路径。
 *
 * @param path - 模块路径，可能带查询。
 * @param directories - 真实目录到逻辑目录的映射。
 * @returns 编译内容使用的逻辑文件路径。
 */
export function logicalContentFile(
  path: string,
  directories: ReadonlyMap<string, string>,
): string {
  const separator = path.indexOf('?');
  const file = separator < 0 ? path : path.slice(0, separator);

  let current = dirname(file);

  for (;;) {
    const logical = directories.get(current);

    if (logical !== undefined) {
      return join(logical, relative(current, file));
    }
    const parent = dirname(current);

    if (parent === current) {
      return file;
    }
    current = parent;
  }
}

/**
 * 编译内容目录中的全部文件，生成页面、类型路径和搜索索引。
 *
 * @param project - 解析后的站点工程信息。
 * @param compile - 内容编译器，默认使用当前工程创建。
 * @param scanned - 已扫描的内容文件路径，省略时重新扫描。
 * @returns 内容目录的索引结果。
 * @throws 存在编译失败时抛出 `ContentCompileError`。
 */
export async function indexContent(
  project: Project,
  compile = createCompiler(project),
  scanned?: readonly string[],
): Promise<ContentIndex> {
  const files = scanned ?? (await scanContent(project.content)).files;
  const failures: ContentFailure[] = [];
  const compiled: Array<{ file: string; result: CompiledContent }> = [];

  for (const file of files) {
    try {
      compiled.push({
        file,
        // 按内容目录下的逻辑路径编译，符号链接目录的路由与产物路径保持在 content 内。
        result: await compile(join(project.content, file)),
      });
    } catch (error) {
      failures.push({ file, url: pageUrl(file), error });
    }
  }

  if (failures.length) {
    throw new ContentCompileError(failures);
  }
  const conflicts = findRouteConflicts(
    compiled.map(({ file, result }) => ({ url: result.page.url, file })),
  );

  if (conflicts.length) {
    throw new ContentRouteError(conflicts);
  }
  const index: ContentIndex = {
    pages: [],
    entries: [],
    paths: contentPaths(files),
    search: [],
  };

  for (const { file, result } of compiled) {
    if (!Object.hasOwn(project.config.redirects, result.page.url)) {
      index.entries.push(file);
    }
    index.pages.push(result.page);
    index.search.push(...result.search);
  }
  return index;
}
