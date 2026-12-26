import type { SearchOptions, SearchResult } from './types';

/** 先校验查询参数，仅在启用搜索且关键词非空时加载引擎。 */
export async function queryLocalIndex(
  url: string | undefined,
  query: string,
  { directory, limit = 20 }: SearchOptions = {},
): Promise<SearchResult[]> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error('Search limit must be a positive integer.');
  }
  const text = query.trim();

  if (!url || !text) {
    return [];
  }
  const engine = await import('./local');

  return engine.search(url, text, { directory, limit });
}
