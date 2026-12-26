import { useCallback } from 'react';

import { useRenderContext } from '../context';
import type { ContentPage, Frontmatter } from '../data';
import type { ContentPageUrl } from '../index';
import { queryLocalIndex } from '../search/query';
import type { SearchOptions } from '../search/types';

/** 读取站点信息。 */
export function useSite() {
  return useRenderContext().site;
}

/** 读取当前页面。 */
export function usePage() {
  return useRenderContext().page;
}

/** 读取当前页面的 frontmatter。 */
export function useFrontmatter<T extends Frontmatter = Frontmatter>(): T {
  return usePage().frontmatter as T;
}

/** 读取所有页面的元数据，不加载正文。 */
export function usePages(): readonly ContentPage<ContentPageUrl>[] {
  return useRenderContext().pages as readonly ContentPage<ContentPageUrl>[];
}

/** 索引变化时更新查询函数，主题可以据此刷新当前结果。 */
export function useSearch() {
  const { searchUrl } = useRenderContext();

  return useCallback(
    (query: string, options?: SearchOptions) =>
      queryLocalIndex(searchUrl, query, options),
    [searchUrl],
  );
}
