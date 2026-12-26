import { type SearchResult, useSearch } from 'phyllo';
import { useEffect, useMemo, useReducer, useState } from 'react';

import { searchAlgolia } from './algolia';
import type { DocsSearch } from './docs-data';
import { useDocs } from './use-docs';

/** 本地即时查询，Algolia 等输入暂停后再请求。 */
export function useDocsSearch(query: string, search: DocsSearch) {
  const searchLocal = useSearch();
  const { lang, searchDirectory } = useDocs();
  const { local, appId, apiKey, indexName } =
    search.provider === 'local'
      ? { local: searchLocal }
      : { ...search.options, local: undefined };
  const scope = local ? searchDirectory : lang;
  const [attempt, retry] = useReducer(value => value + 1, 0);

  // 热更新会重建配置对象，按实际参数区分请求。
  const request = useMemo(
    () => ({
      query,
      scope,
      attempt,
      provider: local ?? { appId, apiKey, indexName },
    }),
    [query, local, appId, apiKey, indexName, scope, attempt],
  );
  const [state, setState] = useState<{
    request: typeof request;
    results: SearchResult[] | null;
  }>();

  useEffect(() => {
    const { query, provider, scope } = request;

    if (!query) {
      return;
    }
    const status: { cancelled: boolean; timer?: number } = { cancelled: false };

    async function show(pending: Promise<SearchResult[]>) {
      const results = await pending.catch(() => null);

      if (!status.cancelled) {
        setState({ request, results });
      }
    }

    if (typeof provider === 'function') {
      show(provider(query, { directory: scope }));
    } else {
      status.timer = window.setTimeout(() => {
        show(searchAlgolia(query, provider, scope));
      }, 150);
    }

    return () => {
      status.cancelled = true;
      clearTimeout(status.timer);
    };
  }, [request]);

  // 输入变化时立即移除旧链接，避免回车打开过期结果。
  const results = state?.request === request ? state.results : undefined;

  return {
    results: results ?? [],
    isLoading: !!query && results === undefined,
    failed: results === null,
    retry,
  };
}
