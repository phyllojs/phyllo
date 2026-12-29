import { expect, test } from 'bun:test';

import {
  HeadResources,
  type Resources,
  usePage,
  usePages,
  useSite,
} from 'phyllo';
import { createApp, type PageSource } from 'phyllo/render';
import type { PropsWithChildren } from 'react';

import { resolveHead } from '../src/config';
import { createRenderer, renderRedirect } from '../src/runtime';

const PAGE: PageSource = {
  path: '/page',
  title: 'Page',
  filePath: 'page.mdx',
  frontmatter: {},
  hasContent: true,
};
const APP = {
  site: { base: '/', title: 'Example' },
  pages: [PAGE],
  loaders: { './page.mdx': async () => Page },
};

function Page() {
  return <p>content</p>;
}

function Document({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <title>Theme title</title>
        <HeadResources />
      </head>
      <body>{children}</body>
    </html>
  );
}

function HeadFragment({ children }: PropsWithChildren) {
  return (
    <>
      <head>
        <title>Partial</title>
        <HeadResources />
      </head>
      <body>{children}</body>
    </>
  );
}

function BodyOnly({ children }: PropsWithChildren) {
  return <body>{children}</body>;
}

function Empty() {
  return null;
}

function Fragment({ children }: PropsWithChildren) {
  return <header>{children}</header>;
}

test('文档形态头部资源', async () => {
  const render = createRenderer(createApp({ ...APP, Layout: Document }));
  const resources: Resources = {
    styles: ['/a.css'],
    scripts: ['/a.js'],
    head: resolveHead({
      meta: [{ name: 'theme-color', content: 'red' }],
      script: [{ textContent: 'if (a < b && b < c) init()' }],
      style: [{ textContent: 'a > b { color: red }' }],
      noscript: [{ innerHTML: '<link rel="stylesheet" href="/fallback.css">' }],
    }),
  };
  const html = await render('/page', resources);

  expect(html).toContain('<p>content</p>');
  expect(html).toContain('<title>Theme title</title>');
  expect(html).toContain('rel="stylesheet" href="/a.css"');
  expect(html).toContain('type="module" src="/a.js"');
  expect(html).toContain('name="theme-color" content="red"');
  expect(html).toContain('<script>if (a < b && b < c) init()</script>');
  expect(html).toContain('<style>a > b { color: red }</style>');

  expect(html).toContain(
    '<noscript><link rel="stylesheet" href="/fallback.css"></noscript>',
  );
  expect(html.match(/data-phyllo-resources/g)).toHaveLength(1);
});

test('接管数据保留站内路径', async () => {
  const runtimePages = [
    ...APP.pages,
    { ...PAGE, path: '/404', filePath: '404.mdx' },
  ];
  const resources: Resources = { styles: [], scripts: [] };

  for (const Layout of [Document, HeadFragment, Fragment, BodyOnly, Empty]) {
    const render = createRenderer(
      createApp({
        site: { base: '/docs/' },
        Layout,
        pages: runtimePages,
        loaders: { ...APP.loaders, './404.mdx': async () => Page },
      }),
    );

    const [notFound, page] = await Promise.all([
      render('/404', resources),
      render('/page', resources),
    ]);

    expect(notFound).toContain('"path":"/404"');
    expect(page).toContain('"path":"/page"');
  }

  expect(resources).toEqual({ styles: [], scripts: [] });
});

test('并发渲染隔离站点与页面', async () => {
  function Article() {
    const site = useSite();
    const page = usePage();
    const article = usePages().find(article => article.path === page.path);

    expect(article?.url).toBe(page.url);

    return <a href={page.url}>{site.title}</a>;
  }

  const options = {
    ...APP,
    Layout: Document,
    loaders: { './page.mdx': async () => Article },
  };
  const first = createRenderer(createApp(options));
  const second = createRenderer(
    createApp({
      ...options,
      site: { base: '/docs/', title: 'Guide' },
      pages: [
        PAGE,
        { ...PAGE, path: '/docs/guide', filePath: 'docs/guide.mdx' },
      ],
      loaders: { ...APP.loaders, './docs/guide.mdx': async () => Article },
    }),
  );
  const resources = { styles: [], scripts: [] };
  const [page, guide] = await Promise.all([
    first('/page', resources),
    second('/docs/guide', resources),
  ]);

  expect(page).toContain('<a href="/page">Example</a>');
  expect(guide).toContain('<a href="/docs/docs/guide">Guide</a>');
});

test('虚拟首页使用部署路径', async () => {
  function Home() {
    const page = usePage();
    const pages = usePages();

    expect(page.filePath).toBeUndefined();
    expect(pages.map(article => article.path)).toEqual(['/page']);

    return <a href={page.url}>{page.path}</a>;
  }

  const render = createRenderer(
    createApp({
      ...APP,
      Layout: Home,
      site: { base: '/docs/' },
    }),
  );
  const html = await render('/', { styles: [], scripts: [] });

  expect(html).toContain('<a href="/docs/">/</a>');
});

test('未知页面', async () => {
  const render = createRenderer(createApp({ ...APP, Layout: Document }));

  await expect(render('/missing', { styles: [], scripts: [] })).rejects.toThrow(
    'Cannot render unknown page: /missing',
  );
});

test('片段锚点冲突', async () => {
  function Install() {
    return <h2 id="install">Install</h2>;
  }

  const render = createRenderer(async () => (
    <>
      <Install />
      <Install />
    </>
  ));

  await expect(render('/guide', { styles: [], scripts: [] })).rejects.toThrow(
    'Duplicate anchor #install in /guide',
  );
});

test('锚点按页面隔离', async () => {
  const render = createRenderer(async () => (
    <>
      <template>
        <h2 id="install">Install</h2>
      </template>
      <h2 id="install">Install</h2>
    </>
  ));

  for (const url of ['/guide', '/reference']) {
    const html = await render(url, { styles: [], scripts: [] });

    expect(html).toContain('<h2 id="install">Install</h2>');
  }
});

test('缺少正文模块', async () => {
  const render = createRenderer(
    createApp({ ...APP, Layout: Document, loaders: {} }),
  );

  await expect(render('/page', { styles: [], scripts: [] })).rejects.toThrow(
    'Missing content module: page.mdx',
  );
});

test.each([
  [
    '完整文档缺少资源',
    <html>
      <head />
      <body />
    </html>,
  ],
  ['局部文档缺少资源', <head />],
  [
    '资源放在正文',
    <html>
      <head />
      <body>
        <HeadResources />
      </body>
    </html>,
  ],
  [
    '片段误用头部资源',
    <main>
      <HeadResources />
    </main>,
  ],
] as const)('%s', async (_, output) => {
  const render = createRenderer(createApp({ ...APP, Layout: () => output }));

  await expect(render('/page', { styles: [], scripts: [] })).rejects.toThrow(
    '<HeadResources /> inside <head>',
  );
});

test('局部文档头部资源', async () => {
  const render = createRenderer(createApp({ ...APP, Layout: HeadFragment }));
  const html = await render('/page', {
    styles: ['/a.css'],
    scripts: [],
    head: [],
  });

  expect(html).toContain('<title>Partial</title>');
  expect(html).toContain('rel="stylesheet" href="/a.css"');
  expect(html).toContain('<body><p>content</p></body>');
  expect(html).not.toContain('<html');
  expect(html.match(/data-phyllo-resources/g)).toHaveLength(1);
});

test.each([
  ['正文片段', Fragment, '<header><p>content</p></header>'],
  ['仅 body', BodyOnly, '<body><p>content</p></body>'],
  ['空主题', Empty, ''],
] as const)('%s 自动注入资源', async (_, Layout, content) => {
  const render = createRenderer(createApp({ ...APP, Layout }));
  const html = await render('/page', {
    styles: ['/a.css'],
    scripts: ['/a.js'],
  });

  expect(html.startsWith('<!doctype html>\n')).toBe(true);
  expect(html).not.toContain('<html');
  expect(html).toContain('rel="stylesheet" href="/a.css"');
  expect(html.match(/data-phyllo-resources/g)).toHaveLength(1);

  expect(
    html.endsWith(`<script type="module" src="/a.js"></script>${content}`),
  ).toBe(true);
});

test('重定向页面', () => {
  const html = renderRedirect('/zh');

  expect(html).toContain('<meta http-equiv="refresh" content="0;url=/zh"/>');

  expect(html).toContain(
    'location.replace("/zh" + location.search + location.hash)',
  );
  expect(html).toContain('<noscript><a href="/zh">/zh</a></noscript>');
});
