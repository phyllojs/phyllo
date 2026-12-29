import { expect, test } from 'bun:test';

import { resolveConfig, resolveHead } from '../src/config';

test('head 声明保留 React 属性名', () => {
  expect(resolveHead(undefined)).toEqual([]);

  expect(
    resolveHead({
      meta: [{ httpEquiv: 'refresh', content: '0' }, { charSet: 'utf-8' }],
      link: [{ rel: 'stylesheet', href: '/a.css', className: 'theme' }],
      script: [{ src: '/a.js', noModule: true }],
      style: [{ textContent: 'a {}' }],
    }),
  ).toEqual([
    { tag: 'meta', attrs: { httpEquiv: 'refresh', content: '0' } },
    { tag: 'meta', attrs: { charSet: 'utf-8' } },
    {
      tag: 'link',
      attrs: { rel: 'stylesheet', href: '/a.css', className: 'theme' },
    },
    { tag: 'script', attrs: { src: '/a.js', noModule: true } },
    { tag: 'style', attrs: {}, content: 'a {}' },
  ]);
});

test('head 运行时约束', () => {
  expect(() => resolveHead({ script: [{ textContent: '</script>' }] })).toThrow(
    'head.script content cannot contain a closing script tag.',
  );

  expect(() => resolveHead({ style: [{ textContent: '</style >' }] })).toThrow(
    'head.style content cannot contain a closing style tag.',
  );

  expect(() => resolveHead({ unknown: [] })).toThrow(
    'Unknown head tag: unknown.',
  );

  expect(() => resolveHead({ meta: 'utf-8' })).toThrow(
    'head.meta must be an array.',
  );

  expect(() => resolveHead({ meta: [null] })).toThrow(
    'head.meta entries must be objects.',
  );

  expect(() => resolveHead({ link: [{ href: {} }] })).toThrow(
    'Head attribute href must be a string, number or boolean.',
  );

  for (const href of [undefined, '', ' ', 123, true]) {
    expect(() => resolveHead({ link: [{ href }] })).toThrow(
      'head.link href must be a non-empty string.',
    );
  }

  expect(() => resolveHead({ style: [{}] })).toThrow(
    'head.style entries must include a string textContent.',
  );

  expect(() => resolveHead({ noscript: [{}] })).toThrow(
    'head.noscript entries must include a string innerHTML.',
  );
});

test('脚本来源二选一', () => {
  const src = '/analytics.js';
  const textContent = 'init()';

  for (const script of [{}, { src, textContent }]) {
    expect(() => resolveHead({ script: [script] })).toThrow(
      'head.script entries must specify either src or textContent.',
    );
  }

  for (const value of ['', ' ', true]) {
    expect(() => resolveHead({ script: [{ src: value }] })).toThrow(
      'head.script src must be a non-empty string.',
    );
  }
});

test('拒绝不支持的头部属性', () => {
  const textContent = 'init()';
  const innerHTML = '</script>';

  for (const head of [
    { script: [{ textContent, innerHTML }] },
    { script: [{ textContent, SRC: '/analytics.js' }] },
    { script: [{ textContent, 'data-phyllo-resources': '' }] },
    { style: [{ textContent, innerHTML }] },
    { noscript: [{ textContent, innerHTML }] },
    { meta: [{ textContent }] },
    { link: [{ href: '/custom.css', children: 'CSS' }] },
  ]) {
    expect(() => resolveHead(head)).toThrow('does not accept');
  }
});

test('配置缺省值', () => {
  expect(resolveConfig({ theme: 'phyllo-theme-example' })).toEqual({
    theme: 'phyllo-theme-example',
    base: '/',
    head: [],
    redirects: {},
    search: false,
    content: 'content',
    outdir: 'dist',
    static: {},
    markdown: { highlight: true, remarkPlugins: [], rehypePlugins: [] },
  });

  const resolved = resolveConfig({
    theme: 'phyllo-theme-example',
    title: 'Site',
    lang: 'zh-CN',
    search: true,
    content: 'docs',
    outdir: 'public',
    head: { meta: [{ name: 'theme-color', content: '#fff' }] },
    markdown: { highlight: false },
  });

  expect(resolved).toMatchObject({
    title: 'Site',
    lang: 'zh-CN',
    search: true,
    content: 'docs',
    outdir: 'public',
    head: [{ tag: 'meta', attrs: { name: 'theme-color', content: '#fff' } }],
  });
  expect(resolved.markdown.highlight).toBe(false);
});

test('部署路径', () => {
  const theme = 'phyllo-theme-example';
  const head = {
    base: { href: '/' },
    link: [{ href: '/logo.svg' }],
    script: [{ src: '/analytics.js' }],
  };

  expect(resolveConfig({ theme, base: '/docs/', head }).head).toEqual([
    { tag: 'base', attrs: { href: '/' } },
    { tag: 'link', attrs: { href: '/docs/logo.svg' } },
    { tag: 'script', attrs: { src: '/docs/analytics.js' } },
  ]);

  for (const base of [
    null,
    'docs/',
    '/docs',
    '//cdn.example.com/',
    '/../',
    '/docs/?v=1',
    '/_phyllo/',
    '/_bun/',
    '/_bun/client/',
  ]) {
    expect(() => resolveConfig({ theme, base })).toThrow('Invalid base.');
  }

  expect(resolveConfig({ theme, base: '/_bundle/' }).base).toBe('/_bundle/');
});

test('静态目录前缀', () => {
  const theme = 'phyllo-theme-example';

  for (const prefix of ['/', '//', '/demo', '/_phyllo/']) {
    expect(() =>
      resolveConfig({ theme, static: { [prefix]: '../demo/dist' } }),
    ).toThrow(`Invalid static prefix: ${prefix}.`);
  }
});

test('配置默认导出', () => {
  class Site {
    theme = 'phyllo-theme-example';
  }

  expect(resolveConfig(new Site()).theme).toBe('phyllo-theme-example');

  expect(() => resolveConfig(undefined)).toThrow(
    'phyllo.config.ts must export a configuration object by default.',
  );
  expect(() => resolveConfig({})).toThrow('theme must be a package name.');
});

test('类型以外的配置约束', () => {
  expect(() =>
    resolveConfig({ theme: 'phyllo-theme-example', lang: 'not a tag' }),
  ).toThrow('Invalid language tag: not a tag.');

  expect(() =>
    resolveConfig({ theme: 'phyllo-theme-example', lang: ['en'] }),
  ).toThrow('lang must be a string.');

  expect(() => resolveConfig({ theme: '' })).toThrow(
    'theme must be a package name.',
  );

  expect(() => resolveConfig({ theme: './local-theme' })).toThrow(
    'theme must be a package name.',
  );

  expect(() =>
    resolveConfig({ theme: 'phyllo-theme-example', head: null }),
  ).toThrow('head must be an object.');

  expect(() =>
    resolveConfig({ theme: 'phyllo-theme-example', title: 1 }),
  ).toThrow('title must be a string.');

  expect(() =>
    resolveConfig({ theme: 'phyllo-theme-example', description: {} }),
  ).toThrow('description must be a string.');

  for (const redirects of [null, new Map([['/old', '/']])]) {
    expect(() =>
      resolveConfig({ theme: 'phyllo-theme-example', redirects }),
    ).toThrow('redirects must be an object.');
  }

  expect(() =>
    resolveConfig({
      theme: 'phyllo-theme-example',
      redirects: { '/a': null },
    }),
  ).toThrow('redirects["/a"] must be a string.');

  expect(() =>
    resolveConfig({ theme: 'phyllo-theme-example', search: null }),
  ).toThrow('search must be a boolean.');

  expect(() =>
    resolveConfig({ theme: 'phyllo-theme-example', content: null }),
  ).toThrow('content must be a string.');

  expect(() =>
    resolveConfig({ theme: 'phyllo-theme-example', outdir: null }),
  ).toThrow('outdir must be a string.');

  expect(() =>
    resolveConfig({ theme: 'phyllo-theme-example', markdown: null }),
  ).toThrow('markdown must be an object.');

  expect(() =>
    resolveConfig({
      theme: 'phyllo-theme-example',
      markdown: { highlight: null },
    }),
  ).toThrow('markdown.highlight must be a boolean.');

  expect(() =>
    resolveConfig({
      theme: 'phyllo-theme-example',
      markdown: { remarkPlugins: null },
    }),
  ).toThrow('markdown.remarkPlugins must be an array.');

  expect(() => resolveConfig({ theme: null })).toThrow(
    'theme must be a package name.',
  );
});
