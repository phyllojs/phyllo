import { equal, ok, rejects } from 'node:assert/strict';
import { mkdir, mkdtempDisposable, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { file, hash, write } from 'bun';

import { dev } from '../packages/core/src/dev';

function clientEntry(page: string) {
  const [, entry] = /src="(\/_bun\/client\/[^"]+)"/.exec(page) ?? [];

  ok(entry, '开发页面缺少客户端入口。');

  return entry;
}

/** 等待开发服务返回指定状态和正文，超时信号也能中止挂起的请求。 */
async function waitFor(
  base: URL,
  pathname: string,
  status: number,
  marker = '',
) {
  const signal = AbortSignal.timeout(20_000);

  let last: string;

  for (;;) {
    try {
      const response = await fetch(new URL(pathname, base), { signal });
      const body = await response.text();
      const found = body.includes(marker);

      if (response.status === status && found) {
        return body;
      }
      last = `${response.status}${!found ? `（缺少 ${marker}）` : ''}`;
    } catch (error) {
      last = String(error);
    }

    if (signal.aborted) {
      throw new Error(`${pathname} 未在时限内变为 ${status}：${last}`);
    }
    await Bun.sleep(200);
  }
}

await using temp = await mkdtempDisposable(
  join(tmpdir(), 'phyllo-dev-recovery-'),
);
const parent = temp.path;
const root = join(parent, 'site');
const linked = join(parent, 'linked-site');
const shared = join(parent, 'shared');
const builds = join(parent, 'builds.log');
const config = join(parent, 'settings.ts');
const status = join(shared, 'Status.tsx');

function writeFragment(path: string, marker: string) {
  return write(path, `${marker}\n`);
}

function settings(content: string, outdir?: string) {
  return [
    'export default {',
    "  theme: 'phyllo-theme-docs',",
    "  title: 'Probe',",
    "  description: 'Dev probe',",
    "  head: { link: [{ rel: 'stylesheet', href: '/custom.css' }] },",
    "  static: { '/demo/': '../demo/dist' },",
    `  content: '${content}',`,
    ...(outdir === undefined ? [] : [`  outdir: '${outdir}',`]),
    '};',
    '',
  ].join('\n');
}

/** 以站点配置执行次数统计重建，日志放在监听范围外。 */
async function buildCount() {
  return (await file(builds).text()).length;
}

/** 等待下一次重建开始，后续请求会等待构建完成。 */
async function waitForBuild(previous: number) {
  const signal = AbortSignal.timeout(20_000);

  for (;;) {
    if ((await buildCount()) !== previous) {
      return;
    }

    if (signal.aborted) {
      throw new Error('开发服务未在时限内开始重建。');
    }
    await Bun.sleep(50);
  }
}

function cssUrls(page: string) {
  return [...page.matchAll(/href="(\/_phyllo\/media\/[a-z0-9]+\.css)"/g)].map(
    ([, url]) => {
      if (url === undefined) {
        throw new Error('CSS 链接缺少媒体地址。');
      }
      return url;
    },
  );
}

async function waitForCss(base: URL, before: readonly string[], index: number) {
  const signal = AbortSignal.timeout(20_000);

  for (;;) {
    const urls = await fetch(new URL('/css-page', base), { signal })
      .then(response => response.text())
      .then(cssUrls, () => undefined);

    if (
      urls !== undefined &&
      urls[index] !== undefined &&
      urls[index] !== before[index]
    ) {
      for (const [other, url] of urls.entries()) {
        if (other !== index && url !== before[other]) {
          throw new Error('未修改的 CSS 媒体地址发生变化。');
        }
      }
      return urls;
    }

    if (signal.aborted) {
      throw new Error('CSS 修改后页面未在时限内更新媒体地址。');
    }
    await Bun.sleep(200);
  }
}

async function writeSite() {
  await write(
    join(root, 'phyllo.config.ts'),
    [
      "import { appendFileSync } from 'node:fs';",
      "appendFileSync(new URL('../builds.log', import.meta.url), '1');",
      "export { default } from '../settings.ts';",
      '',
    ].join('\n'),
  );
  await write(config, settings('content'));
  await mkdir(join(root, 'public/demo'), { recursive: true });
  await mkdir(join(parent, 'demo/dist'), { recursive: true });

  await write(
    join(root, 'public/custom.css'),
    ':root { --accent-color: #7c3aed; }',
  );
  await write(join(root, 'public/logo.svg'), '<svg />');
  await write(status, 'export default () => <span>Offline</span>;');

  await write(
    join(root, 'content/article.mdx'),
    [
      "import Note from './.fragments/note.mdx';",
      "import logo from '../public/logo.svg';",
      "import Status from '../../shared/Status';",
      '',
      '<img src={logo} alt="" />',
      '<Status />',
      '',
      '<Note />',
      '',
    ].join('\n'),
  );
  await writeFragment(join(root, 'content/.fragments/note.mdx'), 'PLAIN_ONE');

  await write(
    join(shared, 'source/alias.mdx'),
    ["import Note from './.fragments/note.mdx';", '', '<Note />', ''].join(
      '\n',
    ),
  );

  await writeFragment(join(shared, 'source/.fragments/note.mdx'), 'ALIAS_ONE');

  await write(join(shared, 'source/article.md'), '# EXTERNAL_ONE\n');
  await symlink(join(shared, 'source'), join(root, 'content/published'));

  // 运行中新增的目录链接，首次编译失败后仅修改外部文章即可恢复。
  await write(join(shared, 'additional/alias.mdx'), '<unclosed');

  // 链接目录根目录没有文章：祖先映射覆盖隐藏片段的真实位置。

  await write(
    join(shared, 'deep/posts/note-page.mdx'),
    [
      "import Note from '../.fragments/note.mdx';",
      '',
      '## Install',
      '',
      '<Note />',
    ].join('\n'),
  );

  await writeFragment(join(shared, 'deep/.fragments/note.mdx'), '## Setup');

  await symlink(join(shared, 'deep'), join(root, 'content/sibling'));

  // 工作目录经符号链接指向可见目录：生成文件不触发重复重建。
  await mkdir(join(root, 'cache'), { recursive: true });
  await symlink(join(root, 'cache'), join(root, '.phyllo'));

  // 隐藏目录符号链接：片段按逻辑路径解析链接，改动参与重建。

  await write(
    join(shared, '.notes/note.mdx'),
    ['[Article](../article.mdx)', '', 'HIDDEN_LINK_ONE', ''].join('\n'),
  );
  await symlink(join(shared, '.notes'), join(root, 'content/.notes'));

  await write(
    join(root, 'content/hidden-link.mdx'),
    ["import Note from './.notes/note.mdx';", '', '<Note />', ''].join('\n'),
  );

  // Markdown 引用的 CSS：普通目录、隐藏目录与目录链接。
  await write(
    join(root, 'content/css-page.mdx'),
    [
      '[Plain CSS](./style-plain.css)',
      '',
      '[Hidden CSS](./.fragments/style-hidden.css)',
      '',
      '[Linked CSS](./published/style-linked.css)',
      '',
    ].join('\n'),
  );
  await write(join(root, 'content/style-plain.css'), '/* plain one */\n');

  await write(
    join(root, 'content/.fragments/style-hidden.css'),
    '/* hidden one */\n',
  );

  await write(join(shared, 'source/style-linked.css'), '/* linked one */\n');

  await symlink(
    join(import.meta.dir, '../docs/node_modules'),
    join(parent, 'node_modules'),
  );
}

// 工作目录不合法时，在写入 bunfig 或启动子进程之前报错。
const invalidRoot = join(parent, 'invalid-site');
const externalWorkDir = join(parent, 'external-work');

await mkdir(invalidRoot);
await mkdir(externalWorkDir);

await write(
  join(invalidRoot, 'phyllo.config.ts'),
  "export default { theme: 'phyllo-theme-docs' };",
);
await symlink(externalWorkDir, join(invalidRoot, '.phyllo'));

await rejects(async () => {
  const server = await dev(invalidRoot, { port: 0 });

  await server.stop();
}, /\.phyllo must be a separate directory inside the project\./);

if (await file(join(externalWorkDir, 'bunfig.toml')).exists()) {
  throw new Error('开发启动校验失败后仍写入了工程外的工作目录。');
}

await writeSite();
await symlink(root, linked);

const first = await dev(linked, { port: 0 });

try {
  // 首次请求前替换被 MDX 导入的图片，服务端也应使用新地址。
  const logo = '<svg viewBox="0 0 24 24" />';

  await write(join(root, 'public/logo.svg'), logo);

  const url = `/_phyllo/media/${hash(logo).toString(16)}.svg`;
  const page = await waitFor(first.url, '/article', 200, url);

  const styles = page.match(/<link [^>]*rel="stylesheet"[^>]*>/g) ?? [];

  ok(page.includes('PLAIN_ONE'), '页面应包含导入的片段。');

  if (styles.length < 2 || !styles.at(-1)?.includes('href="/custom.css"')) {
    throw new Error('站点样式应在主题样式之后加载。');
  }

  // 生成文件和未引用的文件不应触发重建。
  const stable = await buildCount();

  await write(join(root, 'README.md'), '# Docs');
  await write(join(root, 'content/unused.ts'), 'export {};');

  for (let index = 0; index < 5; index += 1) {
    await Bun.sleep(200);

    if ((await buildCount()) !== stable) {
      throw new Error('无关文件不应触发重建。');
    }
  }

  // 静态文件可独立更新，新增同名文件时仍须报错。
  const demo = join(parent, 'demo/dist/index.html');
  const duplicate = join(root, 'public/demo/index.html');

  await write(join(root, 'public/custom.css'), ':root { color: navy; }');
  await waitFor(first.url, '/custom.css', 200, 'navy');
  await write(demo, '<p>Hello</p>');
  await waitFor(first.url, '/demo/index.html', 200, 'Hello');
  await rm(demo);
  await waitFor(first.url, '/demo/index.html', 404);
  equal(await buildCount(), stable, '静态文件变化不应重新编译站点。');

  await write(demo, '<p>Hello world</p>');
  await waitFor(first.url, '/demo/index.html', 200, 'Hello world');
  await write(duplicate, '<p>Demo</p>');
  await waitFor(first.url, '/demo/index.html', 500);
  await rm(duplicate);
  await waitFor(first.url, '/demo/index.html', 200, 'Hello world');

  // 普通导入的站点外组件也需要更新服务端 HTML。
  await write(status, 'export default () => <span>Online</span>;');
  await waitFor(first.url, '/article', 200, 'Online');

  await write(
    join(root, 'content/article.mdx'),
    ["import Note from './.fragments/note.mdx';", '', '<Note />'].join('\n'),
  );
  await waitFor(first.url, url, 404);
  await rm(join(root, 'public/logo.svg'));

  // 补回站点样式后，只改 CSS 就能恢复预览。
  await write(
    join(root, 'content/example.mdx'),
    ["import '../example.css';", '', '# Example'].join('\n'),
  );
  await waitFor(first.url, '/example', 500);
  await write(join(root, 'example.css'), 'h1 { color: blue; }');
  await waitFor(first.url, '/example', 200, 'Example');

  // 项目外文章的修改、增加和删除都更新路由。
  const article = join(shared, 'source/article.md');

  await waitFor(first.url, '/published/article', 200, 'EXTERNAL_ONE');
  await write(article, '# EXTERNAL_TWO\n');
  await waitFor(first.url, '/published/article', 200, 'EXTERNAL_TWO');
  // 文件名里的 ! 不能让 glob 把未收录的草稿也加入构建。
  await write(join(shared, 'source/.draft.mdx'), '<unclosed');

  const added = join(shared, 'source/!new.md');

  await write(added, '# EXTERNAL_NEW\n');
  await waitFor(first.url, '/published/!new', 200, 'EXTERNAL_NEW');
  await rm(added);
  await waitFor(first.url, '/published/!new', 404);

  // 只删除或恢复链接目标，引用它的文章没有改动。

  await write(
    join(shared, 'source/nested/page.md'),
    '[Article](../article.md)',
  );

  const href = 'href="/published/article"';

  await waitFor(first.url, '/published/nested/page', 200, href);
  await rm(article);
  await waitFor(first.url, '/published/nested/page', 500, 'Cannot find page');
  await waitFor(first.url, '/_phyllo/client', 200);
  await write(join(root, 'content/example.mdx'), '# Updated');
  await waitFor(first.url, '/example', 200, 'Updated');
  await waitFor(first.url, '/published/nested/page', 500, 'Cannot find page');

  // 同名重建后，检查客户端正文，避免仅凭服务端标题判断更新成功。
  await write(article, ['# Article', '', 'Recreated'].join('\n'));
  await waitFor(first.url, '/published/nested/page', 200, href);

  const restored = await waitFor(
    first.url,
    '/published/article',
    200,
    'Recreated',
  );

  await waitFor(first.url, clientEntry(restored), 200, 'Recreated');

  await writeFragment(join(root, 'content/.fragments/note.mdx'), '<unclosed');
  await waitFor(first.url, '/article', 500);
  await writeFragment(join(root, 'content/.fragments/note.mdx'), 'PLAIN_TWO');
  await waitFor(first.url, '/article', 200, 'PLAIN_TWO');

  // 地址冲突时无法生成路由表，其他页面也不能继续显示旧内容。
  const duplicatePage = join(root, 'content/example.md');

  await write(duplicatePage, '# Example');

  await waitFor(first.url, '/article', 500, 'Duplicate content route /example');
  await rm(duplicatePage);
  await waitFor(first.url, '/article', 200, 'PLAIN_TWO');

  // 项目目录之外、经目录链接映射的隐藏片段。
  await waitFor(first.url, '/published/alias', 200, 'ALIAS_ONE');

  await writeFragment(join(shared, 'source/.fragments/note.mdx'), '<unclosed');
  await waitFor(first.url, '/published/alias', 500);

  await writeFragment(join(shared, 'source/.fragments/note.mdx'), 'ALIAS_TWO');
  await waitFor(first.url, '/published/alias', 200, 'ALIAS_TWO');

  // 只改链接目录中的隐藏片段，验证它和正文的锚点冲突及恢复。
  const note = join(shared, 'deep/.fragments/note.mdx');
  const notePage = '/sibling/posts/note-page';

  await waitFor(first.url, notePage, 200, 'id="setup"');
  await writeFragment(note, '## Install');
  await waitFor(first.url, notePage, 500);
  await writeFragment(note, '## Install \\{#cli-install\\}');
  await waitFor(first.url, notePage, 200, 'id="cli-install"');

  // 隐藏目录符号链接中的片段改动触发重建。
  await waitFor(first.url, '/hidden-link', 200, 'HIDDEN_LINK_ONE');

  await write(
    join(shared, '.notes/note.mdx'),
    ['[Article](../article.mdx)', '', 'HIDDEN_LINK_TWO', ''].join('\n'),
  );
  await waitFor(first.url, '/hidden-link', 200, 'HIDDEN_LINK_TWO');

  // Markdown 引用的 CSS：逐个修改，分别验证三种监听范围。
  const cssPage = await waitFor(first.url, '/css-page', 200, 'Plain CSS');
  const cssFiles = [
    join(root, 'content/style-plain.css'),
    join(root, 'content/.fragments/style-hidden.css'),
    join(shared, 'source/style-linked.css'),
  ] as const;

  let cssHrefs = cssUrls(cssPage);

  if (cssHrefs.length !== cssFiles.length) {
    throw new Error('Markdown 引用的 CSS 未生成媒体地址。');
  }

  for (const [index, file] of cssFiles.entries()) {
    await write(file, `/* updated ${index} */\n`);
    cssHrefs = await waitForCss(first.url, cssHrefs, index);
  }

  const [plain] = cssFiles;

  await rm(plain);
  await waitFor(first.url, '/css-page', 500, 'Cannot find asset');
  await write(plain, '/* restored */');
  await waitFor(first.url, '/css-page', 200, 'Plain CSS');

  await symlink(join(shared, 'additional'), join(root, 'content/additional'));
  await waitFor(first.url, '/additional/alias', 500);

  await write(join(shared, 'additional/alias.mdx'), '# ADDITIONAL_FIXED\n');
  await waitFor(first.url, '/additional/alias', 200, 'ADDITIONAL_FIXED');

  // 间接配置切换内容目录，新目录的隐藏片段有错误。

  await write(
    join(root, 'new-content/article2.mdx'),
    ["import Note from './.fragments/note.mdx';", '', '<Note />', ''].join(
      '\n',
    ),
  );

  await writeFragment(
    join(root, 'new-content/.fragments/note.mdx'),
    '<unclosed',
  );
  await write(config, settings('new-content'));
  await waitFor(first.url, '/article2', 500);

  await writeFragment(
    join(root, 'new-content/.fragments/note.mdx'),
    'NEW_FIXED',
  );
  await waitFor(first.url, '/article2', 200, 'NEW_FIXED');

  // 配置切换后，旧的项目外内容目录不再触发重建。
  const switched = await buildCount();

  await write(join(shared, 'source/unused.md'), '# UNUSED\n');
  await rm(status);
  await Bun.sleep(1000);

  if ((await buildCount()) !== switched) {
    throw new Error('已移除的外部依赖不应触发重建。');
  }
} finally {
  await first.stop();
}

// 启动即失败：只修项目外的隐藏片段恢复。
await write(config, settings('content'));

await writeFragment(join(shared, 'source/.fragments/note.mdx'), '<unclosed');

const second = await dev(linked, { port: 0 });

try {
  await waitFor(second.url, '/published/alias', 500, 'note.mdx');
  await waitFor(second.url, '/article', 200, 'PLAIN_TWO');

  await writeFragment(
    join(shared, 'source/.fragments/note.mdx'),
    'EXTERNAL_STARTUP_FIXED',
  );

  await waitFor(second.url, '/published/alias', 200, 'EXTERNAL_STARTUP_FIXED');
} finally {
  await second.stop();
}

// 废弃片段：同一进程中移除导入后改坏片段源文件不阻断应用，
// 恢复导入时错误重新暴露，修好后恢复并输出新内容。
const pagePath = join(root, 'new-content/deprecated.mdx');
const fragmentPath = join(root, 'new-content/.fragments/dep.mdx');

await write(config, settings('new-content'));

await write(
  pagePath,
  ["import Note from './.fragments/dep.mdx';", '', '<Note />', ''].join('\n'),
);
await writeFragment(fragmentPath, 'DEP_ONE');

const third = await dev(linked, { port: 0 });

try {
  await waitFor(third.url, '/deprecated', 200, 'DEP_ONE');

  await write(pagePath, ['# Removed', '', 'NO_IMPORT', ''].join('\n'));
  await waitFor(third.url, '/deprecated', 200, 'NO_IMPORT');

  const previous = await buildCount();

  await writeFragment(fragmentPath, '<unclosed');
  await Bun.sleep(500);
  equal(await buildCount(), previous, '移除导入的片段不应触发重建。');
  await waitFor(third.url, '/deprecated', 200, 'NO_IMPORT');

  await write(
    pagePath,
    ["import Note from './.fragments/dep.mdx';", '', '<Note />', ''].join('\n'),
  );
  await waitFor(third.url, '/deprecated', 500);

  await writeFragment(fragmentPath, 'DEP_TWO');
  await waitFor(third.url, '/deprecated', 200, 'DEP_TWO');
} finally {
  await third.stop();
}

// 输出目录改为内容目录：编译失败后只修隐藏片段即可恢复。

await write(
  join(root, 'dist/article3.mdx'),
  ["import Note from './.fragments/note.mdx';", '', '<Note />', ''].join('\n'),
);
await writeFragment(join(root, 'dist/.fragments/note.mdx'), '<unclosed');
await rm(join(parent, 'demo'), { recursive: true });

await write(
  config,
  "export default { theme: 'phyllo-theme-docs', title: 123 };",
);

const fourth = await dev(linked, { port: 0 });

try {
  // 首次配置校验失败，只修复站点外的配置模块。
  await waitFor(fourth.url, '/article', 500);

  const previous = await buildCount();

  await write(config, settings('content'));
  await waitForBuild(previous);
  await waitFor(fourth.url, '/article', 500);

  // 只补齐配置引用的外部构建产物。
  await write(join(parent, 'demo/dist/index.html'), '<p>Hello</p>');
  await waitFor(fourth.url, '/demo/index.html', 200, 'Hello');
  await waitFor(fourth.url, '/article', 200, 'PLAIN_TWO');

  await write(config, settings('dist', 'new-dist'));
  await waitFor(fourth.url, '/article3', 500);

  await writeFragment(join(root, 'dist/.fragments/note.mdx'), 'OUTDIR_FIXED');
  await waitFor(fourth.url, '/article3', 200, 'OUTDIR_FIXED');
} finally {
  await fourth.stop();
}

console.log('开发监听与错误恢复验证通过。');
