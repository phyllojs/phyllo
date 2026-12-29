import { expect, test } from 'bun:test';

import { type ContentPage, type PageData, withBase } from 'phyllo';

import { type DocsFrontmatter, resolveDocs } from '../src/hooks/docs-data';

const SITE = { base: '/docs/' };

/**
 * 构造内容页面。
 */
function contentPage(
  path: string,
  title: string,
  frontmatter: DocsFrontmatter = {},
): ContentPage {
  return {
    ...currentPage(path, frontmatter),
    title,
    filePath: path === '/' ? 'index.mdx' : `${path.slice(1)}/index.mdx`,
  };
}

/**
 * 构造当前页面。
 */
function currentPage(
  path: string,
  frontmatter: DocsFrontmatter = {},
): PageData {
  return {
    path,
    url: withBase(SITE.base, path),
    title: path,
    frontmatter,
    hasContent: true,
  };
}

test('默认布局与界面文案', () => {
  const data = resolveDocs({
    site: { ...SITE, title: 'Site' },
    page: currentPage('/'),
    pages: [],
  });

  expect(data.layout).toBe('home');
  expect(data.home).toBe('/docs/');
  expect(data.isHome).toBe(true);
  expect(data.text.home).toBe('Overview');
  expect(data.search).toBe(false);
  expect(data.searchDirectory).toBe('');
  expect(data.languages).toEqual([]);
  expect(data.breadcrumbs).toEqual([]);

  const article = resolveDocs({
    site: { ...SITE, title: 'Site', lang: 'zh-CN' },
    page: currentPage('/guide'),
    pages: [contentPage('/', 'Home'), contentPage('/guide', 'Guide')],
  });

  expect(article.layout).toBe('doc');
  expect(article.text.home).toBe('概览');
  expect(article.lang).toBe('zh-CN');
});

test('语言范围解析', () => {
  const root: DocsFrontmatter = {
    locales: {
      '/zh/': { lang: 'zh-CN', label: '简体中文' },
      '/en/': { lang: 'en', label: 'English' },
    },
  };
  const pages = [
    contentPage('/', 'Home', root),
    contentPage('/zh', '概览'),
    contentPage('/zh/guide', '指南'),
    contentPage('/en/guide', 'Guide'),
  ];
  const home = resolveDocs({ site: SITE, page: currentPage('/zh'), pages });

  expect(home.languages.find(item => item.lang === 'en')).toMatchObject({
    url: undefined,
  });

  const data = resolveDocs({
    site: SITE,
    page: currentPage('/zh/guide'),
    pages,
  });

  expect(data.home).toBe('/docs/zh');
  expect(data.lang).toBe('zh-CN');
  expect(data.text.home).toBe('概览');
  expect(data.searchDirectory).toBe('zh');
  expect(data.languages).toHaveLength(2);

  expect(data.languages.find(item => item.lang === 'en')?.url).toBe(
    '/docs/en/guide',
  );

  expect(data.languages.find(item => item.lang === 'zh-CN')).toMatchObject({
    label: '简体中文',
    current: true,
    url: '/docs/zh/guide',
  });

  const english = resolveDocs({
    site: SITE,
    page: currentPage('/en/guide'),
    pages,
  });

  expect(english.home).toBeUndefined();
  expect(english.searchDirectory).toBe('en');

  expect(english.languages.find(item => item.lang === 'zh-CN')?.url).toBe(
    '/docs/zh/guide',
  );
});

test('语言范围不能嵌套，与配置顺序无关', () => {
  const entries = [
    ['/docs/', { lang: 'en', label: 'English' }],
    ['/docs/zh/', { lang: 'zh-CN', label: '中文' }],
  ] satisfies [string, { lang: string; label: string }][];

  for (const locales of [
    Object.fromEntries(entries),
    Object.fromEntries(entries.toReversed()),
  ]) {
    expect(() =>
      resolveDocs({
        site: SITE,
        page: currentPage('/docs/zh/guide'),
        pages: [contentPage('/', 'Home', { locales })],
      }),
    ).toThrow('Locale ranges cannot overlap: /docs/ and /docs/zh/.');
  }
});

test('语言范围按完整路径段匹配', () => {
  const data = resolveDocs({
    site: SITE,
    page: currentPage('/docs/zhongwen/guide'),
    pages: [
      contentPage('/', 'Home', {
        locales: {
          '/docs/zh/': { lang: 'zh-CN', label: '中文' },
          '/docs/zhongwen/': { lang: 'en', label: 'English' },
        },
      }),
    ],
  });

  expect(data.home).toBeUndefined();
  expect(data.lang).toBe('en');
  expect(data.searchDirectory).toBe('docs/zhongwen');
});

test('语言范围校验', () => {
  expect(() =>
    resolveDocs({
      site: SITE,
      page: currentPage('/'),
      pages: [
        contentPage('/', 'Home', {
          locales: { zh: { lang: 'zh', label: '中文' } },
        }),
      ],
    }),
  ).toThrow('Invalid locale prefix: zh. Use an encoded /directory/ prefix.');

  expect(() =>
    resolveDocs({
      site: SITE,
      page: currentPage('/'),
      pages: [
        contentPage('/', 'Home', {
          locales: { '/zh/': { lang: '', label: '中文' } },
        }),
      ],
    }),
  ).toThrow('Locale /zh/ requires lang and label.');

  expect(() =>
    resolveDocs({
      site: SITE,
      page: currentPage('/'),
      pages: [
        contentPage('/', 'Home', {
          locales: {
            '/zh/': { lang: 'zh-CN', label: '中文' },
            '/cn/': { lang: 'zh-CN', label: '中文' },
          },
        }),
      ],
    }),
  ).toThrow('Duplicate locale language: zh-CN.');
});

test('多语言首页覆盖根导航配置', () => {
  const pages = [
    contentPage('/', 'Home', {
      locales: { '/zh/': { lang: 'zh-CN', label: '中文' } },
      nav: [{ label: 'Root', href: '/zh' }],
    }),
    contentPage('/zh', '概览', { nav: [{ label: '本地', href: '/zh' }] }),
  ];
  const data = resolveDocs({
    site: SITE,
    page: currentPage('/zh'),
    pages,
  });

  expect(data.isHome).toBe(true);
  expect(data.layout).toBe('home');

  const root = resolveDocs({ site: SITE, page: currentPage('/'), pages });

  expect(root.nav).toEqual([{ label: 'Root', href: '/docs/zh' }]);
  expect(data.nav).toEqual([{ label: '本地', href: '/docs/zh' }]);
  expect(data.activeNav?.label).toBe('本地');
});

test('语言首页地址冲突', () => {
  const root = contentPage('/', 'Home', {
    locales: { '/en/': { lang: 'en', label: 'English' } },
  });
  const article = { ...contentPage('/en', 'English'), filePath: 'en.mdx' };

  expect(() =>
    resolveDocs({ site: SITE, page: root, pages: [root, article] }),
  ).toThrow(
    'Locale /en/ conflicts with en.mdx. Use en/index.mdx for the locale home page.',
  );
});

test('多语言首页导航空值处理', () => {
  const root: DocsFrontmatter = {
    locales: { '/zh/': { lang: 'zh-CN', label: '中文' } },
    nav: [{ label: 'Root', href: '/zh' }],
  };
  const inherit = resolveDocs({
    site: SITE,
    page: currentPage('/zh'),
    pages: [contentPage('/', 'Home', root), contentPage('/zh', '概览')],
  });

  expect(inherit.nav).toEqual([{ label: 'Root', href: '/docs/zh' }]);

  const cleared = resolveDocs({
    site: SITE,
    page: currentPage('/zh'),
    pages: [
      contentPage('/', 'Home', root),
      contentPage('/zh', '概览', { nav: [] }),
    ],
  });

  expect(cleared.nav).toEqual([]);

  expect(() =>
    resolveDocs({
      site: SITE,
      page: currentPage('/zh'),
      pages: [
        contentPage('/', 'Home', root),
        contentPage('/zh', '概览', { nav: null } as unknown as DocsFrontmatter),
      ],
    }),
  ).toThrow('nav must be an array of sections, links or dropdowns.');
});

test('导航与面包屑', () => {
  const root: DocsFrontmatter = {
    nav: [
      {
        label: '指南',
        sidebar: [
          {
            label: '开始',
            items: [
              { href: '/zh/guide', label: '介绍' },
              { href: '/zh/guide/install' },
            ],
          },
        ],
      },
      { label: 'GitHub', href: 'https://github.com/phyllojs/phyllo' },
    ],
  };
  const pages = [
    contentPage('/', 'Home', root),
    contentPage('/zh', '概览'),
    contentPage('/zh/guide', '介绍'),
    contentPage('/zh/guide/install', '安装'),
  ];
  const data = resolveDocs({
    site: SITE,
    page: currentPage('/zh/guide/install'),
    pages,
  });

  const [section] = data.sections;
  const [guide, github] = data.nav;

  expect(data.activeNav?.label).toBe('指南');
  expect(data.breadcrumbs).toEqual(['开始']);
  expect(data.previous?.href).toBe('/docs/zh/guide');
  expect(data.next).toBeUndefined();
  expect(data.sections).toHaveLength(1);
  expect(section?.label).toBe('开始');

  expect(section?.items).toMatchObject([
    { href: '/docs/zh/guide', label: '介绍' },
    { href: '/docs/zh/guide/install', label: '安装' },
  ]);
  expect(guide).toMatchObject({ label: '指南', href: '/docs/zh/guide' });

  expect(github).toMatchObject({
    label: 'GitHub',
    href: 'https://github.com/phyllojs/phyllo',
  });

  const first = resolveDocs({
    site: SITE,
    page: currentPage('/zh/guide'),
    pages,
  });

  expect(first.previous).toBeUndefined();
  expect(first.next?.label).toBe('安装');
});

test('首页按所属章节显示侧栏', () => {
  const home = contentPage('/', '概览', {
    layout: 'doc',
    nav: [
      {
        label: '指南',
        sidebar: [{ label: '入门', items: [{ href: '/guide' }] }],
      },
      {
        label: '参考',
        sidebar: [
          { label: '配置', items: [{ href: '/' }, { href: '/config' }] },
        ],
      },
    ],
  });
  const data = resolveDocs({
    site: SITE,
    page: home,
    pages: [
      home,
      contentPage('/guide', '指南'),
      contentPage('/config', '配置'),
    ],
  });
  const [section] = data.sections;

  expect(data.firstPage).toBe('/docs/guide');
  expect(data.activeNav?.label).toBe('参考');
  expect(section?.label).toBe('配置');
  expect(data.breadcrumbs).toEqual(['配置']);
  expect(data.next?.href).toBe('/docs/config');
});

test('侧栏跟随文章标题更新', () => {
  const home = contentPage('/', 'Home', {
    nav: [
      {
        label: '指南',
        sidebar: [{ label: '开始', items: [{ href: '/install' }] }],
      },
    ],
  });

  for (const title of ['安装', '安装与配置']) {
    const page = contentPage('/install', title);
    const data = resolveDocs({ site: SITE, page, pages: [home, page] });
    const [section] = data.sections;

    expect(section?.items).toMatchObject([
      { href: '/docs/install', label: title },
    ]);
  }
});

test('导航校验', () => {
  const cases: [DocsFrontmatter, string][] = [
    [
      {
        nav: [
          {
            label: '指南',
            sidebar: [{ label: '开始', items: [{ href: '/missing' }] }],
          },
        ],
      },
      'Sidebar article not found: /missing',
    ],
    [
      { nav: [{ label: '指南', href: 'foo' }] },
      'Link must be an absolute path or URL: foo',
    ],
    [
      { nav: [{ label: '指南' } as never] },
      'Nav sections require label and a non-empty sidebar.',
    ],
    [
      { nav: [{ href: '/guide' } as never] },
      'Nav entries require label and either href or sidebar.',
    ],
  ];

  for (const [root, message] of cases) {
    expect(() =>
      resolveDocs({
        site: SITE,
        page: currentPage('/guide'),
        pages: [contentPage('/', 'Home', root), contentPage('/guide', 'Guide')],
      }),
    ).toThrow(message);
  }

  // 重定向与公共文件不在内容页面集合中，导航链接只校验地址形式。
  const linked = resolveDocs({
    site: SITE,
    page: currentPage('/guide'),
    pages: [
      contentPage('/', 'Home', {
        nav: [
          { label: '重定向', href: '/old-guide' },
          { label: '公共文件', href: '/manual.pdf' },
          { label: 'GitHub', href: '//github.com/phyllojs/phyllo' },
          { label: '安装', href: '#install' },
        ],
      }),
      contentPage('/guide', 'Guide'),
    ],
  });

  expect(linked.nav).toEqual([
    { label: '重定向', href: '/docs/old-guide' },
    { label: '公共文件', href: '/docs/manual.pdf' },
    { label: 'GitHub', href: '//github.com/phyllojs/phyllo' },
    { label: '安装', href: '#install' },
  ]);

  expect(() =>
    resolveDocs({
      site: SITE,
      page: currentPage('/guide'),
      pages: [
        contentPage('/', 'Home', {
          nav: [
            {
              label: 'A',
              sidebar: [{ label: 'S', items: [{ href: '/guide' }] }],
            },
            {
              label: 'B',
              sidebar: [{ label: 'S', items: [{ href: '/guide' }] }],
            },
          ],
        }),
        contentPage('/guide', 'Guide'),
      ],
    }),
  ).toThrow('Duplicate navigation article: /guide');
});

test('布局校验', () => {
  expect(() =>
    resolveDocs({
      site: SITE,
      page: currentPage('/guide', { layout: 'blog' as never }),
      pages: [contentPage('/', 'Home'), contentPage('/guide', 'Guide')],
    }),
  ).toThrow('Invalid layout for /guide: blog');

  const data = resolveDocs({
    site: SITE,
    page: currentPage('/guide', { layout: false }),
    pages: [contentPage('/', 'Home'), contentPage('/guide', 'Guide')],
  });

  expect(data.layout).toBe(false);
});

test('首页资源与链接', () => {
  const home = contentPage('/', 'Home', {
    logo: '/logo.svg',
    links: [{ icon: 'rss', href: '/feed.xml' }],
    hero: {
      image: { src: '/preview.png', alt: '预览' },
      actions: [{ label: '开始', href: '/guide' }],
    },
  });
  const data = resolveDocs({ site: SITE, page: home, pages: [home] });

  expect(data.site.logo).toBe('/docs/logo.svg');
  expect(data.site.links).toEqual([{ icon: 'rss', href: '/docs/feed.xml' }]);
  expect(data.hero?.image?.src).toBe('/docs/preview.png');
  expect(data.hero?.actions).toEqual([{ label: '开始', href: '/docs/guide' }]);
  expect(data.frontmatter.hero?.image?.src).toBe('/preview.png');
});

test('首页配置结构校验', () => {
  const resolve = (frontmatter: DocsFrontmatter) =>
    resolveDocs({
      site: SITE,
      page: currentPage('/', frontmatter),
      pages: [contentPage('/', 'Home')],
    });

  expect(() => resolve({ hero: false as never })).toThrow(
    'hero must be an object with title, description, image or actions.',
  );

  expect(() => resolve({ hero: { image: 'pic.svg' } as never })).toThrow(
    'hero.image requires src and alt.',
  );

  expect(() => resolve({ hero: { title: null } as never })).toThrow(
    'hero.title must be a string.',
  );

  expect(() => resolve({ hero: { title: 123 } as never })).toThrow(
    'hero.title must be a string.',
  );

  expect(() => resolve({ hero: { description: false } as never })).toThrow(
    'hero.description must be a string.',
  );

  expect(() => resolve({ hero: { actions: null } as never })).toThrow(
    'hero.actions requires links with label and href.',
  );

  expect(() => resolve({ hero: { actions: 'start' } as never })).toThrow(
    'hero.actions requires links with label and href.',
  );

  expect(() =>
    resolve({ hero: { actions: [{ label: '', href: '/guide' }] } }),
  ).toThrow('hero.actions requires links with label and href.');

  expect(() => resolve({ features: { wrong: 'value' } as never })).toThrow(
    'features must be an array of entries with title and description.',
  );

  expect(() => resolve({ features: [{} as never] })).toThrow(
    'features must be an array of entries with title and description.',
  );

  // 合法的空数组与空字符串保留，不套用默认值。
  expect(resolve({ features: [] }).layout).toBe('home');

  expect(resolve({ hero: { title: '' } }).layout).toBe('home');

  expect(resolve({ hero: { actions: [] } }).layout).toBe('home');

  expect(
    resolve({
      hero: { title: 'Hello', actions: [{ label: 'Start', href: '/guide' }] },
      features: [],
    }).layout,
  ).toBe('home');
});

test('搜索配置', () => {
  const local = resolveDocs({
    site: { ...SITE, search: true },
    page: currentPage('/guide'),
    pages: [contentPage('/', 'Home'), contentPage('/guide', 'Guide')],
  });

  expect(local.search).toEqual({ provider: 'local' });

  expect(() =>
    resolveDocs({
      site: SITE,
      page: currentPage('/guide'),
      pages: [
        contentPage('/', 'Home', { search: { provider: 'local' } }),
        contentPage('/guide', 'Guide'),
      ],
    }),
  ).toThrow('Local search requires search: true in phyllo.config.ts.');

  const algolia = resolveDocs({
    site: SITE,
    page: currentPage('/guide'),
    pages: [
      contentPage('/', 'Home', {
        search: {
          provider: 'algolia',
          options: { appId: 'A', apiKey: 'K', indexName: 'I' },
        },
      }),
      contentPage('/guide', 'Guide'),
    ],
  });

  expect(algolia.search).toMatchObject({ provider: 'algolia' });

  expect(() =>
    resolveDocs({
      site: SITE,
      page: currentPage('/guide'),
      pages: [
        contentPage('/', 'Home', {
          search: {
            provider: 'algolia',
            options: { appId: '', apiKey: 'K', indexName: 'I' },
          },
        }),
        contentPage('/guide', 'Guide'),
      ],
    }),
  ).toThrow(
    'Algolia search requires appId, apiKey and indexName in search.options.',
  );

  expect(() =>
    resolveDocs({
      site: SITE,
      page: currentPage('/guide'),
      pages: [
        contentPage('/', 'Home', {
          search: { provider: 'meilisearch' } as never,
        }),
        contentPage('/guide', 'Guide'),
      ],
    }),
  ).toThrow('search.provider must be local or algolia.');

  const disabled = resolveDocs({
    site: { ...SITE, search: true },
    page: currentPage('/guide'),
    pages: [
      contentPage('/', 'Home', { search: false }),
      contentPage('/guide', 'Guide'),
    ],
  });

  expect(disabled.search).toBe(false);
});

test('站点标识与链接校验', () => {
  expect(() =>
    resolveDocs({
      site: SITE,
      page: currentPage('/guide'),
      pages: [contentPage('/', 'Home', { logo: '  ' })],
    }),
  ).toThrow('logo must be an image URL.');

  expect(() =>
    resolveDocs({
      site: SITE,
      page: currentPage('/guide'),
      pages: [
        contentPage('/', 'Home', {
          links: [{ icon: 'github', href: '/guide', label: 'GitHub' } as never],
        }),
        contentPage('/guide', 'Guide'),
      ],
    }),
  ).toThrow('Site links require icon and href, without label.');

  expect(() =>
    resolveDocs({
      site: SITE,
      page: currentPage('/guide'),
      pages: [
        contentPage('/', 'Home', {
          links: [{ icon: 'nope' as never, href: '/guide' }],
        }),
        contentPage('/guide', 'Guide'),
      ],
    }),
  ).toThrow('Unsupported link icon: nope');
});
