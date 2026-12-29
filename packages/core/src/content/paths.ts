import { fileUrl, isReservedUrl } from '../routing/routes';

/**
 * 从文章文件推导出的页面路由，不包含重定向和虚拟首页。
 */
export interface ContentPaths {
  /** 逻辑文件路径到页面路径的映射，保留文章顺序。 */
  byFile: ReadonlyMap<string, string>;
  /** 已有源文件的页面路径，按字典序排列。 */
  routes: ReadonlySet<string>;
}

/**
 * 从内容目录中的相对路径推导页面路径。
 *
 * @param filePath - 相对于内容目录的文件路径，使用 `/` 分隔。
 * @returns 页面的规范地址，根路径为 `/`。
 * @throws 文件位于保留的 `/_phyllo/` 目录时抛出错误。
 */
export function pagePath(filePath: string): string {
  const stem = filePath.replace(/\.mdx?$/, '');
  const path = fileUrl(stem === 'index' ? '' : stem.replace(/\/index$/, ''));

  if (isReservedUrl(path)) {
    throw new Error('The /_phyllo/ route is reserved for build resources.');
  }
  return path;
}

/**
 * 在编译正文或生成类型之前确定每个页面路径的唯一来源。
 *
 * @param files - 相对于内容目录的文件路径列表。
 * @throws 多个文件生成同一地址时列出所有冲突地址及源文件。
 */
export function contentPaths(files: readonly string[]): ContentPaths {
  const byFile = new Map<string, string>();

  for (const file of files) {
    byFile.set(file, pagePath(file));
  }
  const routes = new Set([...byFile.values()].sort());

  if (routes.size !== byFile.size) {
    const conflicts: string[] = [];

    for (const [path, entries] of Map.groupBy(byFile, ([, path]) => path)) {
      if (entries.length > 1) {
        const names = entries.map(([file]) => file);

        conflicts.push(
          `Duplicate content route ${path}: ${names.join(' and ')}`,
        );
      }
    }
    throw new Error(conflicts.join('\n'));
  }
  return { byFile, routes };
}
