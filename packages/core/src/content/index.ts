import { readdir, realpath, stat } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

import { hash } from 'bun';
import type { SearchDocument } from 'phyllo';
import type { PageSource } from 'phyllo/render';

import type { Project } from '../config/project';
import type { ContentCache, createCompiler } from './compile';
import type { ContentPaths } from './paths';

/**
 * 内容目录的索引结果。
 */
export interface ContentIndex {
  /** 全部内容页面。 */
  pages: PageSource[];
  /** 需要作为页面入口打包的正文文件。 */
  entries: string[];
  /** 启用本地搜索时生成的索引地址。 */
  searchUrl?: string;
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
 * @param file - 模块的真实路径。
 * @param directories - 真实目录到逻辑目录的映射。
 * @returns 编译内容使用的逻辑文件路径。
 */
export function logicalContentFile(
  file: string,
  directories: ReadonlyMap<string, string>,
): string {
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

/** 开发与构建共用的内容模块加载环境。 */
export interface ContentLoader {
  /** 解析后的站点工程信息。 */
  project: Project;
  /** 内容编译器。 */
  compile: ReturnType<typeof createCompiler>;
  /** 收集构建产物的映射。 */
  files: Map<string, Blob | string>;
  /** 真实目录到内容逻辑目录的映射。 */
  directories: ReadonlyMap<string, string>;
  /** 开发时记录配置和两端入口的依赖与已编译正文。 */
  devInputs?: {
    files: Set<string>;
    content: Map<string, string>;
    cache: ContentCache;
  };
}

/** 按逻辑路径编译正文，将引用的资源加入本次构建，返回模块源码。 */
export async function loadContent(
  path: string,
  { compile, directories, files, devInputs }: ContentLoader,
) {
  const source = logicalContentFile(path, directories);
  const { assets, code } = await compile(source);

  for (const { target, content } of assets.values()) {
    files.set(target, content);
  }
  devInputs?.content.set(path, code);

  return code;
}

/**
 * 编译收录的文章，生成页面、正文入口和搜索索引。
 *
 * @param paths - 已通过冲突检查的文章路径。
 * @param loader - 与打包阶段共用的内容加载环境。
 * @returns 内容目录的索引结果。
 * @throws 静态构建中存在编译失败的文章时抛出错误。
 */
export async function indexContent(
  { byFile }: ContentPaths,
  { project, compile, files }: ContentLoader,
): Promise<ContentIndex> {
  const pages: PageSource[] = [];
  const entries: string[] = [];
  const search: SearchDocument[] = [];

  for (const [file, path] of byFile) {
    const result = await compile(join(project.content, file));

    pages.push(result.page);

    // 重定向源页保留元数据，正文只在被显式导入时打包。
    if (!Object.hasOwn(project.config.redirects, path)) {
      entries.push(file);
      search.push(...result.search);
    }
  }

  if (!project.config.search) {
    return { pages, entries };
  }

  const json = JSON.stringify(search);
  const path = `_phyllo/search-${hash(json).toString(16)}.json`;

  files.set(
    path,
    new Blob([json], { type: 'application/json; charset=utf-8' }),
  );

  return { pages, entries, searchUrl: project.config.base + path };
}
