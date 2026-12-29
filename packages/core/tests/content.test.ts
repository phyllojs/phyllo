import { expect, test } from 'bun:test';

import type { Root } from 'hast';

import { resolveConfig } from '../src/config';
import type { Project } from '../src/config/project';
import { compileContent } from '../src/content/compile';
import { contentPaths, pagePath } from '../src/content/paths';
import { createTypeSource } from '../src/content/types';

const project: Project = {
  root: '/site',
  content: '/site/content',
  outdir: '/site/dist',
  workDir: '/site/.phyllo',
  config: resolveConfig({
    theme: 'phyllo-theme-example',
    title: 'Site title',
    description: 'Site description',
    search: true,
    markdown: { highlight: false },
  }),
};

test('页面路由映射', () => {
  expect(pagePath('index.mdx')).toBe('/');
  expect(pagePath('guide/index.md')).toBe('/guide');
  expect(pagePath('guide/setup.mdx')).toBe('/guide/setup');

  expect(pagePath('中文/文章.mdx')).toBe(
    `/${encodeURIComponent('中文')}/${encodeURIComponent('文章')}`,
  );
});

test('保留前缀报错', () => {
  expect(() => pagePath('_phyllo/a.mdx')).toThrow(
    'The /_phyllo/ route is reserved for build resources.',
  );
});

test('标题与内容状态', async () => {
  const heading = await compileContent(
    project,
    '/site/content/example.mdx',
    ['# Hello', '', 'Body'].join('\n'),
  );

  expect(heading.page).toMatchObject({
    path: '/example',
    title: 'Hello',
    hasContent: true,
  });

  const index = await compileContent(
    project,
    '/site/content/index.mdx',
    'Body',
  );

  expect(index.page).toMatchObject({
    path: '/',
    title: 'Site title',
    hasContent: true,
  });

  const empty = await compileContent(project, '/site/content/empty.mdx', '');

  expect(empty.page).toMatchObject({
    path: '/empty',
    title: 'empty',
    hasContent: false,
  });
});

test.each(['md', 'mdx'])('frontmatter 校验（%s）', async format => {
  const file = `example.${format}`;
  const compile = (value: string) =>
    compileContent(
      project,
      `/site/content/${file}`,
      ['---', value, '---', ''].join('\n'),
    );

  await expect(compile('title: 1')).rejects.toThrow(
    `Frontmatter title must be a string: ${file}`,
  );

  await expect(compile('description: false')).rejects.toThrow(
    `Frontmatter description must be a string: ${file}`,
  );

  await expect(compile('- a')).rejects.toThrow(
    `Frontmatter must be an object: ${file}`,
  );
});

test('仅 MDX 导出 frontmatter', async () => {
  const md = await compileContent(project, '/site/content/example.md', '');
  const mdx = await compileContent(project, '/site/content/example.mdx', '');

  expect(md.code).not.toContain('export const frontmatter');
  expect(mdx.code).toContain('export const frontmatter');
});

test('Markdown 中的 HTML', async () => {
  const markdown = await compileContent(
    project,
    '/site/content/page.md',
    '<div class="notice">Visible HTML</div>\n',
  );

  expect(markdown.code).toContain('className="notice"');
  expect(markdown.code).toContain('Visible HTML');

  const mdx = await compileContent(
    project,
    '/site/content/page.mdx',
    '<div className="notice">Visible HTML</div>\n',
  );

  expect(mdx.code).toContain('className="notice"');
  expect(mdx.code).toContain('Visible HTML');
});

test('导入说明符保持源码写法', async () => {
  const result = await compileContent(
    project,
    '/site/content/example.mdx',
    [
      '---',
      'title: T',
      '---',
      '',
      "export const example = `import Widget from './Widget.tsx';`;",
      "import Widget from './Widget.tsx';",
      '',
      "export const lazy = () => import('./Lazy.tsx');",
      '',
      '<Widget />',
      '',
    ].join('\n'),
  );

  expect(result.code).toContain("import Widget from './Widget.tsx';");
  expect(result.code).toContain("`import Widget from './Widget.tsx';`");
  expect(result.code).toContain("import('./Lazy.tsx')");
  expect(result.code).not.toContain('/site/content/Widget.tsx');
});

test.each(['md', 'mdx'])('frontmatter 与搜索摘要（%s）', async format => {
  const { page, search } = await compileContent(
    project,
    `/site/content/example.${format}`,
    [
      '---',
      'title: Welcome',
      'description: Hello',
      '---',
      '',
      '# Guide',
      '',
      'World',
    ].join('\n'),
  );
  const [summary] = search;

  expect(page).toMatchObject({ title: 'Welcome', description: 'Hello' });

  expect(summary).toMatchObject({
    title: 'Welcome',
    text: 'Hello Guide World',
  });
});

test('自动锚点避开显式锚点', async () => {
  const { search } = await compileContent(
    project,
    '/site/content/guide.mdx',
    ['## Install', '', '## Install', '', '## Setup \\{#install\\}'].join('\n'),
  );

  expect(search.map(section => section.url)).toEqual([
    '/guide',
    '/guide#install-2',
    '/guide#install-3',
    '/guide#install',
  ]);
});

test.each(['md', 'mdx'])('相对文章链接（%s）', async format => {
  const { byFile } = contentPaths(['guide/index.md']);
  const result = await compileContent(
    project,
    `/site/content/example.${format}`,
    '[Guide](./guide/index.md?lang=en#install)',
    byFile,
  );

  expect(result.code).toContain('"/guide?lang=en#install"');
});

test.each(['md', 'mdx'])('子路径链接（%s）', async format => {
  const { byFile } = contentPaths(['docs/guide.md']);
  const { code, page, search } = await compileContent(
    { ...project, config: { ...project.config, base: '/docs/' } },
    `/site/content/index.${format}`,
    [
      '[Guide](./docs/guide.md?lang=en#install)',
      '![Logo](/logo.svg)',
      '[CDN](//cdn.example.com/)',
      '[Install](#install)',
      '',
      '## Install',
    ].join('\n'),
    byFile,
  );

  expect(page.path).toBe('/');
  expect(code).toContain('"/docs/docs/guide?lang=en#install"');
  expect(code).toContain('"/docs/logo.svg"');
  expect(code).toContain('"//cdn.example.com/"');
  expect(code).toContain('"#install"');
  expect(search.map(section => section.url)).toEqual([
    '/docs/',
    '/docs/#install',
  ]);
});

test.each(['md', 'mdx'])('引用式链接（%s）', async format => {
  const { byFile } = contentPaths(['guide.md']);
  const { code } = await compileContent(
    project,
    `/site/content/example.${format}`,
    [
      '[安装][guide]',
      '',
      '[guide]: ./guide.md#install',
      '[guide]: ./old.md',
      '[draft]: ./draft.md',
    ].join('\n'),
    byFile,
  );

  expect(code).toContain('"/guide#install"');
});

test.each(['./install.md', './.parts/note.mdx'])(
  '无效文章链接（%s）',
  async link => {
    const { byFile } = contentPaths(['install.mdx']);

    await expect(
      compileContent(
        project,
        '/site/content/example.mdx',
        `[Read](${link})`,
        byFile,
      ),
    ).rejects.toThrow(`Cannot find page: example.mdx: ${link}`);
  },
);

test('旧文章地址重定向', async () => {
  const { byFile } = contentPaths(['guide/install.mdx']);
  const result = await compileContent(
    {
      ...project,
      config: {
        ...project.config,
        redirects: { '/install': '/guide/install' },
      },
    },
    '/site/content/index.md',
    '[Install](./install.mdx)',
    byFile,
  );

  expect(result.code).toContain('"/install"');
});

test('链接越界报错', async () => {
  await expect(
    compileContent(project, '/site/content/example.mdx', '[Up](../outside.md)'),
  ).rejects.toThrow(
    'Content link escapes the content directory: example.mdx: ../outside.md',
  );
});

test('搜索分节', async () => {
  const result = await compileContent(
    project,
    '/site/content/example.mdx',
    ['# Title', 'intro', '## Section', 'body', '# Appendix', 'notes'].join(
      '\n\n',
    ),
  );
  const [page, section] = result.search;

  expect(result.search).toHaveLength(2);

  expect(page).toMatchObject({
    url: '/example',
    heading: '',
    text: 'intro Appendix notes',
  });

  expect(section).toMatchObject({
    url: '/example#section',
    heading: 'Section',
    text: 'body',
  });
});

test('重复锚点按页面收录', async () => {
  const { search } = await compileContent(
    project,
    '/site/content/guide.mdx',
    [
      'export const Tab = ({ active, children }) => active ? children : null;',
      '<Tab active><h2 id="setup">npm</h2>npm install</Tab>',
      '<Tab><h2 id="setup">Bun</h2>bun add</Tab>',
      '## Setup',
    ].join('\n\n'),
  );
  const [page] = search;

  expect(search.map(section => section.url)).toEqual([
    '/guide',
    '/guide#setup-2',
  ]);
  expect(page?.text).toBe('npm npm install Bun bun add');
});

test.each(['md', 'mdx'])('搜索文本保留行内词语与块分隔（%s）', async format => {
  const result = await compileContent(
    project,
    `/site/content/example.${format}`,
    [
      'hel**lo** world',
      '',
      '你`好`世界',
      '',
      'one<br />two',
      '',
      '- three',
      '- four',
      '',
      '| a | b |',
      '| - | - |',
      '| c | d |',
    ].join('\n'),
  );

  const [page] = result.search;

  expect(page?.text).toBe('hello world 你好世界 one two three four a b c d');
});

test('关闭搜索仍生成页面标题和锚点', async () => {
  const result = await compileContent(
    { ...project, config: { ...project.config, search: false } },
    '/site/content/example.mdx',
    ['# Hello', '', '## world', '', '你好世界'].join('\n'),
  );

  expect(result.page.title).toBe('Hello');
  expect(result.code).toContain('id="world"');
  expect(result.search).toEqual([]);
});

test('页面数据与搜索索引读取插件处理后的内容', async () => {
  const result = await compileContent(
    {
      ...project,
      config: {
        ...project.config,
        markdown: {
          ...project.config.markdown,
          rehypePlugins: [
            () => (tree: Root) => {
              for (const node of tree.children) {
                if (node.type === 'element' && /^h[12]$/.test(node.tagName)) {
                  node.properties.id = `${node.tagName}-final`;
                  node.children = [{ type: 'text', value: node.tagName }];
                }
              }
            },
          ],
        },
      },
    },
    '/site/content/example.mdx',
    ['# Original', '', '## Original section', '', 'hello world'].join('\n'),
  );
  const [, section] = result.search;

  expect(result.page.title).toBe('h1');
  expect(result.code).toContain('id="h2-final"');

  expect(section).toMatchObject({
    url: '/example#h2-final',
    title: 'h1',
    heading: 'h2',
    text: 'hello world',
  });
});

test('代码高亮保留搜索词语的连续性', async () => {
  const result = await compileContent(
    {
      ...project,
      config: {
        ...project.config,
        markdown: { ...project.config.markdown, highlight: true },
      },
    },
    '/site/content/example.mdx',
    ['```js', 'const hello = "你好世界";', '```'].join('\n'),
  );
  const [page] = result.search;

  expect(page?.text).toBe('const hello = "你好世界";');
});

test.each([false, true])(
  '正文状态读取插件处理后的内容（%j）',
  async content => {
    const result = await compileContent(
      {
        ...project,
        config: {
          ...project.config,
          markdown: {
            ...project.config.markdown,
            rehypePlugins: [
              () => (tree: Root) => {
                tree.children = content
                  ? [
                      {
                        type: 'element',
                        tagName: 'p',
                        properties: {},
                        children: [{ type: 'text', value: 'hello world' }],
                      },
                    ]
                  : [];
              },
            ],
          },
        },
      },
      '/site/content/example.mdx',
      content ? '' : 'hello world',
    );

    expect(result.page.hasContent).toBe(content);
    expect(result.search).toHaveLength(content ? 1 : 0);
  },
);

test.each(['md', 'mdx'])(
  'HTML 标题使用同一套锚点和分节规则（%s）',
  async format => {
    const result = await compileContent(
      project,
      `/site/content/example.${format}`,
      ['<h1>Hello</h1>', '', '<h2>world</h2>', '', '你好世界'].join('\n'),
    );

    const [, section] = result.search;

    expect(result.page.title).toBe('Hello');

    expect(section).toMatchObject({
      url: '/example#world',
      heading: 'world',
      text: '你好世界',
    });
  },
);

test('不改写动态 id，静态标题仍可搜索', async () => {
  const result = await compileContent(
    project,
    '/site/content/example.mdx',
    ['export const id = "world";', '', '<h2 id={id}>hello world</h2>'].join(
      '\n',
    ),
  );

  const [page] = result.search;

  expect(result.code).toContain('id={id}');
  expect(page?.text).toBe('hello world');
});

test('动态章节标题不重复收录页面描述', async () => {
  const { search } = await compileContent(
    project,
    '/site/content/guide.mdx',
    [
      '---',
      'description: Getting started',
      'section: Setup',
      '---',
      '',
      '<h2 id="setup">{frontmatter.section}</h2>',
      '',
      'Install Bun',
    ].join('\n'),
  );
  const [page, section] = search;

  expect(page?.text).toBe('Getting started');
  expect(section).toMatchObject({ url: '/guide#setup', text: 'Install Bun' });
});

test('标题 id 遵循 JSX 属性展开顺序', async () => {
  const result = await compileContent(
    project,
    '/site/content/example.mdx',
    [
      'export const attrs = { id: "actual" };',
      '<h2 {...attrs}>hello</h2>',
      '<h2 id="static" {...attrs}>world</h2>',
      '<h2 {...attrs} id="fixed">你好世界</h2>',
      '<h2 {...attrs}>hello world</h2>',
    ].join('\n\n'),
  );

  const [page, section] = result.search;

  expect(result.code).not.toContain('id="hello"');

  expect(result.search.map(section => section.url)).toEqual([
    '/example',
    '/example#fixed',
  ]);
  expect(page?.text).toBe('hello world hello world');
  expect(section?.text).toBe('');
});

test.each(['md', 'mdx'])('搜索索引收录 HTML 正文（%s）', async format => {
  const result = await compileContent(
    project,
    `/site/content/example.${format}`,
    [
      '# hel<span>lo</span> world',
      '## 你<span>好</span>世界',
      '<div title="attribute_only">hello</div><div>world</div>',
      '<form>hello</form><fieldset><legend>world</legend></fieldset>',
      format === 'md'
        ? 'hello<!-- comment_only -->world'
        : [
            'hello{/* comment_only */}world',
            '',
            '{"expression_only"}',
            '',
            'hello<components.Widget />world',
          ].join('\n'),
      '<script>script_only</script>',
      '<style>style_only</style>',
    ].join('\n\n'),
  );

  const [, section] = result.search;

  expect(result.page.title).toBe('hello world');

  expect(section).toMatchObject({
    url: `/example#${encodeURIComponent('你好世界')}`,
    heading: '你好世界',
    text:
      format === 'md'
        ? 'hello world hello world helloworld'
        : 'hello world hello world helloworld hello world',
  });
});

test('文章顺序与地址排序', () => {
  const { byFile, routes } = contentPaths([
    'guide-start.md',
    'guide/index.mdx',
  ]);

  expect([...byFile]).toEqual([
    ['guide-start.md', '/guide-start'],
    ['guide/index.mdx', '/guide'],
  ]);
  expect([...routes]).toEqual(['/guide', '/guide-start']);
});

test('重复页面地址', () => {
  expect(() =>
    contentPaths([
      'guide.md',
      'guide/index.mdx',
      'other.mdx',
      'setup.md',
      'setup.mdx',
    ]),
  ).toThrow(
    [
      'Duplicate content route /guide: guide.md and guide/index.mdx',
      'Duplicate content route /setup: setup.md and setup.mdx',
    ].join('\n'),
  );
});

test('页面与目录类型', () => {
  const paths = contentPaths([
    'index.mdx',
    'zh/guide/index.md',
    'zh/guide/setup.mdx',
  ]);
  const source = createTypeSource(paths);

  expect(source).toContain('interface ContentPages {');
  expect(source).toContain('"/": true;');
  expect(source).toContain('"/zh/guide": true;');
  expect(source).toContain('"/zh/guide/setup": true;');
  expect(source).toContain('interface ContentDirectories {');
  expect(source).toContain('"zh": true;');
  expect(source).toContain('"zh/guide": true;');
});
