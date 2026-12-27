import { fileUrl, isReservedUrl } from '../routing/routes';

/**
 * 从文章文件推导出的页面路由，不包含重定向和虚拟首页。
 */
export interface ContentPaths {
  /** 逻辑文件路径到页面地址的映射，保留文章顺序。 */
  byFile: ReadonlyMap<string, string>;
  /** 已有源文件的页面地址，按字典序排列。 */
  urls: ReadonlySet<string>;
}

/**
 * 从内容目录中的相对路径推导页面地址。
 *
 * @param filePath - 相对于内容目录的文件路径，使用 `/` 分隔。
 * @returns 页面的规范地址，根路径为 `/`。
 * @throws 文件位于保留的 `/_phyllo/` 目录时抛出错误。
 */
export function pageUrl(filePath: string): string {
  const path = filePath.replace(/\.mdx?$/, '');
  const url = fileUrl(path === 'index' ? '' : path.replace(/\/index$/, ''));

  if (isReservedUrl(url)) {
    throw new Error('The /_phyllo/ route is reserved for build resources.');
  }
  return url;
}

/**
 * 在编译正文或生成类型之前确定每个页面地址的唯一来源。
 *
 * @param files - 相对于内容目录的文件路径列表。
 * @throws 多个文件生成同一地址时列出所有冲突地址及源文件。
 */
export function contentPaths(files: readonly string[]): ContentPaths {
  const byFile = new Map<string, string>();

  for (const file of files) {
    byFile.set(file, pageUrl(file));
  }
  const urls = new Set([...byFile.values()].sort());

  if (urls.size !== byFile.size) {
    const conflicts: string[] = [];

    for (const [url, entries] of Map.groupBy(byFile, ([, url]) => url)) {
      if (entries.length > 1) {
        const names = entries.map(([file]) => file);

        conflicts.push(
          `Duplicate content route ${url}: ${names.join(' and ')}`,
        );
      }
    }
    throw new Error(conflicts.join('\n'));
  }
  return { byFile, urls };
}
