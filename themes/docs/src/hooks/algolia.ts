import type { SearchResult } from 'phyllo';

import { parseDocSearchRecord } from './algolia-record';

/**
 * Algolia 搜索配置。
 */
export interface AlgoliaOptions {
  appId: string;
  apiKey: string;
  indexName: string;
}

interface LiteClient {
  search(options: {
    requests: {
      indexName: string;
      query: string;
      hitsPerPage: number;
      facetFilters?: string[];
      attributesToRetrieve: string[];
      attributesToHighlight: string[];
    }[];
  }): Promise<{ results: ({ hits: unknown[] } | Record<string, never>)[] }>;
}

interface AlgoliaModule {
  liteClient(appId: string, apiKey: string): LiteClient;
}

const SEGMENTER = new Intl.Segmenter('und', { granularity: 'word' });

function tokenize(text: string): string[] {
  // 部分浏览器会将中文词语标记为非词语，按字符类别保留有效内容。
  return [...SEGMENTER.segment(text)]
    .filter(part => /[\p{L}\p{N}]/u.test(part.segment))
    .map(part => part.segment);
}

function snippet(text: string, terms: string[]): string {
  const pattern = terms
    .map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  const position = pattern ? text.search(new RegExp(pattern, 'i')) : 0;
  const start = Math.max(0, position - 48);
  const excerpt = text.slice(start, start + 180);

  return `${start ? '…' : ''}${excerpt}${start + 180 < text.length ? '…' : ''}`;
}

/** 按 appId 与 apiKey 缓存的 Algolia 客户端。 */
const clients = new Map<string, LiteClient>();

async function loadClient(appId: string, apiKey: string): Promise<LiteClient> {
  const key = JSON.stringify([appId, apiKey]);
  const existing = clients.get(key);

  if (existing) {
    return existing;
  }

  try {
    // 保留可选依赖的异步加载，字符串断言避免类型检查要求站点预先安装 SDK。
    const sdk = (await import('algoliasearch/lite' as string)) as AlgoliaModule;
    const client = sdk.liteClient(appId, apiKey);

    clients.set(key, client);

    return client;
  } catch {
    throw new Error(
      'Install algoliasearch to use Algolia search in phyllo-theme-docs.',
    );
  }
}

/** 首次查询时加载 SDK，按当前页面语言筛选 DocSearch 记录。 */
export async function searchAlgolia(
  query: string,
  config: AlgoliaOptions,
  lang?: string,
): Promise<SearchResult[]> {
  const client = await loadClient(config.appId, config.apiKey);
  const response = await client.search({
    requests: [
      {
        indexName: config.indexName,
        query,
        hitsPerPage: 20,
        facetFilters: lang ? [`lang:${lang}`] : undefined,
        attributesToRetrieve: ['url', 'hierarchy', 'content'],
        attributesToHighlight: [],
      },
    ],
  });
  const terms = tokenize(query);
  const results = new Map<string, SearchResult>();

  for (const group of response.results) {
    if (!('hits' in group)) {
      continue;
    }

    for (const value of group.hits) {
      const hit = parseDocSearchRecord(value);
      if (results.has(hit.url)) {
        continue;
      }
      const title = hit.hierarchy.lvl1 || hit.hierarchy.lvl0 || '';
      const heading =
        Array.from(
          { length: 7 },
          (_, level) => hit.hierarchy[`lvl${level}`],
        ).findLast(Boolean) ?? '';

      results.set(hit.url, {
        url: hit.url,
        title,
        heading: heading === title ? '' : heading,
        snippet: snippet(hit.content ?? '', terms),
        terms,
      });
    }
  }
  return [...results.values()];
}
