import { expect, test } from 'bun:test';

import { resolveRoutes } from '../src/routing/routes';

test('路由表生成', () => {
  const { routes } = resolveRoutes(['/guide', '/guide/setup'], []);

  expect([...routes]).toEqual([
    ['/', 'index.html'],
    ['/guide', 'guide.html'],
    ['/guide/setup', 'guide/setup.html'],
  ]);
});

test('编码文件名', () => {
  const url = `/${encodeURIComponent('中文')}`;
  const { routes } = resolveRoutes([url], []);

  expect(routes.get(url)).toBe('中文.html');
});

test('重定向路由', () => {
  const { routes } = resolveRoutes(['/guide'], ['/old', '/guide']);

  expect(routes.get('/old')).toBe('old.html');
  expect(routes.get('/guide')).toBe('guide.html');
});

test('别名生成', () => {
  const { aliases } = resolveRoutes(['/guide'], []);

  expect(aliases.get('/index.html')).toBe('/');
  expect(aliases.get('/guide/')).toBe('/guide');
  expect(aliases.get('/guide.html')).toBe('/guide');
  expect(aliases.has('//')).toBe(false);
});

test('独立的 .html 路由', () => {
  const { routes } = resolveRoutes(['/guide.html'], []);

  expect(routes.get('/guide.html')).toBe('guide.html.html');
});

test('输出地址冲突', () => {
  const message = 'Route /guide generates /guide.html, which is also a route.';

  expect(() => resolveRoutes(['/guide', '/guide.html'], [])).toThrow(message);
  expect(() => resolveRoutes(['/guide.html'], ['/guide'])).toThrow(message);
  expect(() => resolveRoutes(['/guide'], ['/guide.html'])).toThrow(message);
});

test('首页地址冲突', () => {
  expect(() => resolveRoutes(['/index.html'], [])).toThrow(
    'Route / generates /index.html, which is also a route.',
  );
});

test('输出文件重名', () => {
  expect(() => resolveRoutes([], ['/index'])).toThrow(
    'Routes / and /index both generate index.html. Rename one of the content pages or redirects.',
  );
});
