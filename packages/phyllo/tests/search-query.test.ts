import { expect, test } from 'bun:test';

import { queryLocalIndex } from '../src/search/query';
import type { SearchDocument } from '../src/search/types';

const SEARCH_URL = '/index.json';

test('禁用搜索与空查询', async () => {
  expect(await queryLocalIndex(undefined, 'MDX')).toEqual([]);
  expect(await queryLocalIndex(SEARCH_URL, '   ')).toEqual([]);
});

test('查询前校验数量上限', async () => {
  await expect(queryLocalIndex(undefined, 'MDX', { limit: 0 })).rejects.toThrow(
    'Search limit must be a positive integer.',
  );

  await expect(
    queryLocalIndex(SEARCH_URL, '   ', { limit: 1.5 }),
  ).rejects.toThrow('Search limit must be a positive integer.');
});

test('仅匹配页面名称时不列出章节', async () => {
  const page = {
    url: '/install',
    directory: '',
    title: 'Install',
    heading: '',
    text: '',
  };
  const documents: SearchDocument[] = [
    page,
    { ...page, url: '/install#npm', heading: 'npm' },
    { ...page, url: '/install#bun', text: 'Bun' },
    { ...page, url: '/guide', title: 'Guide', text: 'Install' },
  ];
  const data = encodeURIComponent(JSON.stringify(documents));
  const url = `data:application/json,${data}`;
  const results = await queryLocalIndex(url, 'install', { limit: 2 });

  expect(results.map(result => result.url)).toEqual(['/install', '/guide']);

  expect(await queryLocalIndex(url, 'install npm')).toMatchObject([
    { url: '/install#npm' },
  ]);

  expect(await queryLocalIndex(url, 'install bun')).toMatchObject([
    { url: '/install#bun' },
  ]);
});
