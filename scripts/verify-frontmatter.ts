import { ok, rejects } from 'node:assert/strict';
import { mkdtempDisposable, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { write } from 'bun';

import { createBuild, type SiteBuild } from '../packages/core/src/build';

function expectIncludes(
  name: string,
  text: string,
  values: readonly string[],
) {
  for (const value of values) {
    ok(text.includes(value), `${name}缺少：${value}`);
  }
}

await using temp = await mkdtempDisposable(
  join(tmpdir(), 'phyllo-frontmatter-'),
);
const root = temp.path;

function pageHtml(build: SiteBuild, url: string) {
  const filename = build.routes.get(url);
  const value = filename === undefined ? undefined : build.files.get(filename);

  if (typeof value !== 'string') {
    throw new Error(`页面缺少产物：${url}`);
  }
  return value;
}

await write(
  join(root, 'phyllo.config.ts'),
  [
    "import plugin from './plugin';",
    '',
    'export default {',
    "  theme: 'phyllo-theme-docs',",
    "  title: 'Probe',",
    "  description: 'Probe',",
    '  markdown: { remarkPlugins: [plugin] },',
    '};',
    '',
  ].join('\n'),
);

await write(
  join(root, 'plugin.ts'),
  [
    'export default function plugin() {',
    '  return (tree, file) => {',
    "    if (!String(file.path).includes('injected.mdx')) {",
    '      return;',
    '    }',
    '    for (const node of tree.children) {',
    "      if (node.type === 'yaml') {",
    "        node.value += '\\ninjected: from-plugin';",
    '      }',
    '    }',
    '  };',
    '}',
    '',
  ].join('\n'),
);

await write(
  join(root, 'content/index.mdx'),
  [
    '---',
    'locales:',
    '  /en/: { lang: en, label: English }',
    '---',
    '',
    '[Read in English](./en/index.mdx)',
  ].join('\n'),
);
await write(join(root, 'content/en/index.mdx'), '# Guide');

await write(
  join(root, 'content/plain.mdx'),
  [
    '---',
    'title: 示例标题',
    'my-key: 特殊字段',
    'author:',
    '  name: 作者',
    '__proto__:',
    '  marker: 原型字段',
    '---',
    '',
    "import { useFrontmatter } from 'phyllo';",
    '',
    "{'PLAIN=' + frontmatter.title}",
    '',
    "{'HYPHEN=' + frontmatter['my-key']}",
    '',
    "{'NESTED=' + frontmatter.author.name}",
    '',
    "{'EXPORTED_PROTO=' + Object.hasOwn(frontmatter, '__proto__') + ':' + frontmatter.__proto__.marker}",
    '',
    "{'PAGE_PROTO=' + Object.hasOwn(useFrontmatter(), '__proto__') + ':' + useFrontmatter().__proto__.marker}",
    '',
  ].join('\n'),
);

const emptyBody = "{'EMPTY=' + JSON.stringify(frontmatter)}\n";

await write(
  join(root, 'content/empty.mdx'),
  [`---`, `---`, ``, `${emptyBody}`].join('\n'),
);

await write(
  join(root, 'content/comment.mdx'),
  [`---`, `# comment`, `---`, ``, `${emptyBody}`].join('\n'),
);
await write(join(root, 'content/none.mdx'), emptyBody);

await write(
  join(root, 'content/injected.mdx'),
  [
    '---',
    'title: 注入',
    '---',
    '',
    "import { useFrontmatter } from 'phyllo';",
    '',
    "{'EXPORTED=' + frontmatter.injected}",
    '',
    "{'PAGE=' + useFrontmatter().injected}",
    '',
  ].join('\n'),
);

await write(
  join(root, 'content/react-dom.mdx'),
  [
    "import { useState } from 'react';",
    "import { prerender } from 'react-dom/static';",
    '',
    'export function Preview() {',
    "  const [html, setHtml] = useState('');",
    '',
    '  return (',
    '    <>',
    '      <button',
    '        onClick={async () => {',
    '          const { prelude } = await prerender(<strong>PREVIEW_OK</strong>);',
    '          setHtml(await new Response(prelude).text());',
    '        }}',
    '      >',
    '        Preview',
    '      </button>',
    '      <pre>{html}</pre>',
    '    </>',
    '  );',
    '}',
    '',
    '<Preview />',
    '',
  ].join('\n'),
);

await write(
  join(root, 'content/md.md'),
  ['---', 'title: 普通标题', '---', '', 'MD_PAGE_BODY', ''].join('\n'),
);

await write(
  join(root, 'content/fragment-host.mdx'),
  [
    '---',
    'title: 宿主标题',
    '---',
    '',
    "import Note from './.fragments/note.mdx';",
    '',
    '<Note />',
    '',
  ].join('\n'),
);

await write(
  join(root, 'content/.fragments/note.mdx'),
  [
    '---',
    'title: 片段标题',
    '---',
    '',
    "import { useFrontmatter } from 'phyllo';",
    '',
    "{'FRAGMENT=' + frontmatter.title}",
    '',
    "{'HOST=' + useFrontmatter().title}",
    '',
  ].join('\n'),
);

await symlink(
  join(import.meta.dir, '../docs/node_modules'),
  join(root, 'node_modules'),
);

const build = await createBuild(root);

expectIncludes('多语言站点首页', pageHtml(build, '/'), [
  '<a href="/en">Read in English</a>',
]);

expectIncludes('普通字段页面', pageHtml(build, '/plain'), [
  'PLAIN=示例标题',
  'HYPHEN=特殊字段',
  'NESTED=作者',
  'EXPORTED_PROTO=true:原型字段',
  'PAGE_PROTO=true:原型字段',
]);

for (const url of ['/empty', '/comment', '/none']) {
  expectIncludes(`${url} 页面`, pageHtml(build, url), ['EMPTY={}']);
}

expectIncludes('注入字段页面', pageHtml(build, '/injected'), [
  'EXPORTED=from-plugin',
  'PAGE=from-plugin',
]);

expectIncludes('Markdown 页面', pageHtml(build, '/md'), [
  'MD_PAGE_BODY',
  '普通标题',
]);

// 生产构建覆盖带目标条件入口的 react-dom 子路径。
expectIncludes('运行时子路径页面', pageHtml(build, '/react-dom'), ['Preview']);

expectIncludes('片段页面', pageHtml(build, '/fragment-host'), [
  'FRAGMENT=片段标题',
  'HOST=宿主标题',
]);

// 错误场景：非对象 frontmatter 与导出名冲突。
await write(
  join(root, 'content/bad.mdx'),
  ['---', '- a', '- b', '---', '', '# Bad', ''].join('\n'),
);
await rejects(
  createBuild(root),
  /Frontmatter must be an object/,
  '非对象 frontmatter',
);
await rm(join(root, 'content/bad.mdx'));

await write(
  join(root, 'content/conflict.mdx'),
  [
    '---',
    'title: 冲突',
    '---',
    '',
    "export const frontmatter = { title: 'x' };",
    '',
    '# Conflict',
    '',
  ].join('\n'),
);
await rejects(createBuild(root), /frontmatter/, '导出名冲突');

console.log('frontmatter 验证通过。');
