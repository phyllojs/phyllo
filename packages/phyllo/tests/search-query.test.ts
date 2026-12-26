import { expect, test } from 'bun:test';

import { queryLocalIndex } from '../src/search/query';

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
