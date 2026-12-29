import { useCallback } from 'react';

import { useRenderContext } from '../context';
import type { ContentPage, Frontmatter, PageData } from '../data';
import type { ContentPagePath } from '../index';
import { queryLocalIndex } from '../search/query';
import type { SearchOptions } from '../search/types';

/** 读取站点信息。 */
export function useSite() {
  return useRenderContext().site;
}

/** 读取当前页面，虚拟首页的路径为 `/`。 */
export function usePage() {
  return useRenderContext().page as PageData<ContentPagePath | '/'>;
}

/** 读取当前页面的 frontmatter。 */
export function useFrontmatter<T extends Frontmatter = Frontmatter>(): T {
  return usePage().frontmatter as T;
}

/** 读取文章元数据，不包含虚拟首页，也不加载正文。 */
export function usePages() {
  return useRenderContext().pages as readonly ContentPage<ContentPagePath>[];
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
