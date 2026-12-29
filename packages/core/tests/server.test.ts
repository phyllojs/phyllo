import { expect, test } from 'bun:test';

import { resolveRequest } from '../src/dev/server';

const state = {
  redirects: new Map<string, string>([
    ['/old', '/new'],
    ['/home', '/'],
  ]),
  aliases: new Map<string, string>([
    ['/page/', '/page'],
    ['/page.html', '/page'],
  ]),
  routes: new Map<string, string>([
    ['/', 'index.html'],
    ['/page', 'page.html'],
    ['/old', 'old.html'],
  ]),
  files: new Map<string, Blob | string>([['note.txt', 'plain text']]),
  staticFiles: new Map([['logo.svg', '/site/public/logo.svg']]),
};

test('重定向与别名优先', () => {
  expect(resolveRequest('/old', state)).toEqual({
    type: 'redirect',
    destination: '/new',
    status: 302,
  });

  for (const alias of ['/page/', '/page.html']) {
    expect(resolveRequest(alias, state)).toEqual({
      type: 'redirect',
      destination: '/page',
      status: 308,
    });
  }
});

test('子路径预览', () => {
  const request = (path: string) => resolveRequest(path, state, '/docs/');

  for (const path of ['/', '/docs', '/docs/home']) {
    expect(request(path)).toEqual({
      type: 'redirect',
      destination: '/docs/',
      status: 302,
    });
  }
  expect(request('/docs/')).toEqual({ type: 'page', path: '/' });
  expect(request('/docs/page')).toEqual({ type: 'page', path: '/page' });
  expect(request('/docs/logo.svg')).toEqual({
    type: 'static',
    source: '/site/public/logo.svg',
  });
  expect(request('/docs/old')).toMatchObject({
    destination: '/docs/new',
    status: 302,
  });
  expect(request('/docs/page.html')).toMatchObject({
    destination: '/docs/page',
    status: 308,
  });
  expect(request('/logo.svg')).toEqual({ type: 'missing' });
  expect(request('/docs-other/page')).toEqual({ type: 'missing' });
});

test('编码地址与输出文件', () => {
  const encoded = {
    staticFiles: new Map<string, string>(),
    redirects: new Map<string, string>([['/%E5%86%85%E5%AE%B9', '/new']]),
    aliases: new Map<string, string>([
      ['/a%20b/', '/a%20b'],
      ['/a%20b.html', '/a%20b'],
    ]),
    routes: new Map<string, string>([['/a%20b', 'a b.html']]),
    files: new Map<string, Blob | string>([['图片.png', new Blob(['img'])]]),
  };

  expect(resolveRequest('/a%20b', encoded)).toEqual({
    type: 'page',
    path: '/a%20b',
  });

  for (const alias of ['/a%20b/', '/a%20b.html']) {
    expect(resolveRequest(alias, encoded)).toEqual({
      type: 'redirect',
      destination: '/a%20b',
      status: 308,
    });
  }

  expect(resolveRequest('/%E5%86%85%E5%AE%B9', encoded)).toEqual({
    type: 'redirect',
    destination: '/new',
    status: 302,
  });

  const file = resolveRequest('/%E5%9B%BE%E7%89%87.png', encoded);

  expect(file.type).toBe('file');
  expect(resolveRequest('/%zz', encoded)).toEqual({ type: 'missing' });
  expect(resolveRequest('/a b', encoded)).toEqual({ type: 'missing' });
});

test('页面与静态文件', () => {
  expect(resolveRequest('/page', state)).toEqual({
    type: 'page',
    path: '/page',
  });

  expect(resolveRequest('/logo.svg', state)).toEqual({
    type: 'static',
    source: '/site/public/logo.svg',
  });

  expect(resolveRequest('/note.txt', state)).toEqual({ type: 'missing' });
  expect(resolveRequest('/nope', state)).toEqual({ type: 'missing' });
});
