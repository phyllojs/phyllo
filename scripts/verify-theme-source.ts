import { ok, rejects } from 'node:assert/strict';
import { mkdir, mkdtempDisposable, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { file, hash, write } from 'bun';

import { createBuild, type SiteBuild } from '../packages/core/src/build';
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
  join(tmpdir(), 'phyllo-theme-source-'),
);
const root = temp.path;
await using external = await mkdtempDisposable(
  join(tmpdir(), 'phyllo-theme-outer-'),
);
const outer = external.path;
const nodeModules = join(root, 'node_modules');
const repo = join(import.meta.dir, '..');
const resources = { styles: [], scripts: [], head: [] };

function renderHtml(build: SiteBuild) {
  return build.render('/page', resources);
}

/** 使用当前主题构建并渲染示例页。 */
async function renderTheme(development = true) {
  const build = await createBuild(root, { development });

  return renderHtml(build);
}

async function checkPage(base: URL, marker: string) {
  const page = await waitFor(base, '/page', 200, marker);

  await waitFor(base, clientEntry(page), 200, marker);
}

async function writeTheme(
  name: string,
  entry: string | { browser: string; default: string },
  files: Record<string, string>,
  browser?: Record<string, string>,
) {
  const directory = join(nodeModules, name);

  for (const [path, source] of Object.entries(files)) {
    await write(join(directory, path), source);
  }
  await write(
    join(directory, 'package.json'),
    JSON.stringify({
      name,
      type: 'module',
      exports: typeof entry === 'string' ? `./${entry}` : { '.': entry },
      browser,
    }),
  );
}

function useTheme(name: string) {
  return write(
    join(root, 'phyllo.config.ts'),
    `export default { theme: ${JSON.stringify(name)} };\n`,
  );
}

function writePage(source: string) {
  return write(join(root, 'content/page.mdx'), source);
}

function tsxLayout(marker: string) {
  return [
    `import type { PropsWithChildren } from 'react';`,
    ``,
    `export default function Layout({ children }: PropsWithChildren) {`,
    `  return <div data-theme="${marker}">{children}</div>;`,
    `}`,
    ``,
  ].join('\n');
}

function jsLayout(marker: string) {
  return [
    `import { createElement } from 'react';`,
    ``,
    `export default function Layout({ children }) {`,
    `  return createElement('main', { 'data-theme': '${marker}' }, children);`,
    `}`,
    ``,
  ].join('\n');
}

function tsLayout(marker: string) {
  return [
    `import { type PropsWithChildren, createElement } from 'react';`,
    ``,
    `export default function Layout({ children }: PropsWithChildren) {`,
    `  return createElement('main', { 'data-theme': '${marker}' }, children);`,
    `}`,
    ``,
  ].join('\n');
}

async function linkRuntime(directory: string) {
  await mkdir(directory, { recursive: true });

  for (const name of ['phyllo', 'react', 'react-dom']) {
    await symlink(join(repo, 'docs/node_modules', name), join(directory, name));
  }
}

await linkRuntime(nodeModules);
await writePage('# Page\n');

// 依赖目录内的主题按原始路径导入，嵌套源码随重建更新。
await useTheme('theme-src');

await writeTheme('theme-src', 'src/index.tsx', {
  'src/index.tsx': [
    "import Heading from './parts/heading.mjs';",
    "import type { PropsWithChildren } from 'react';",
    '',
    'export default function Layout({ children }: PropsWithChildren) {',
    '  return (',
    '    <div data-theme="src-one">',
    '      <Heading />',
    '      {children}',
    '    </div>',
    '  );',
    '}',
    '',
  ].join('\n'),
  'src/parts/heading.mjs': [
    'export default function Heading() {',
    "  return 'HEADING_ONE';",
    '}',
    '',
  ].join('\n'),
});

const first = await createBuild(root, { development: true });
const app = await file(join(root, '.phyllo/dev/app.ts')).text();

if (!app.includes('from "theme-src"')) {
  throw new Error('生成入口应按包名导入主题，由打包器按构建目标解析入口。');
}

if (/(?:^|\/)theme-[a-f0-9]+\//.test(app)) {
  throw new Error('生成入口不应使用主题副本路径。');
}

const firstHtml = await renderHtml(first);

if (
  !firstHtml.includes('data-theme="src-one"') ||
  !firstHtml.includes('HEADING_ONE')
) {
  throw new Error('依赖目录内的主题未按原始路径渲染。');
}

await Bun.sleep(10);

await write(
  join(nodeModules, 'theme-src/src/parts/heading.mjs'),
  [
    'export default function Heading() {',
    "  return 'HEADING_TWO';",
    '}',
    '',
  ].join('\n'),
);

const nested = await createBuild(root, {
  development: true,
  previous: first,
});

if (!(await renderHtml(nested)).includes('HEADING_TWO')) {
  throw new Error('嵌套源码变化未在开发构建中生效。');
}

// 主题自己的嵌套依赖：开发与生产选择一致。
await useTheme('theme-deps');

await writeTheme('theme-deps', 'src/index.tsx', {
  'src/index.tsx': [
    "import dep from 'theme-dep';",
    "import type { PropsWithChildren } from 'react';",
    '',
    'export default function Layout({ children }: PropsWithChildren) {',
    '  return (',
    '    <div data-theme="deps" data-dep={dep}>',
    '      {children}',
    '    </div>',
    '  );',
    '}',
    '',
  ].join('\n'),
  'node_modules/theme-dep/package.json': JSON.stringify({
    name: 'theme-dep',
    type: 'module',
    exports: './index.mjs',
  }),
  'node_modules/theme-dep/index.mjs': "export default 'THEME_DEP_ONE';\n",
});

await writeTheme('theme-dep', 'index.mjs', {
  'index.mjs': "export default 'SITE_DEP_TWO';\n",
});

const depsDev = await renderTheme();
const depsProd = await renderTheme(false);

for (const [name, html] of [
  ['开发构建', depsDev],
  ['生产构建', depsProd],
] as const) {
  if (
    !html.includes('data-dep="THEME_DEP_ONE"') ||
    html.includes('SITE_DEP_TWO')
  ) {
    throw new Error(`${name}未使用主题自己的嵌套依赖。`);
  }
}

// Layout 与正文按包名导入的主题组件共享同一个主题模块实例。
await useTheme('theme-context');

await writeTheme('theme-context', 'src/index.tsx', {
  'src/index.tsx': [
    "import { type PropsWithChildren, useContext } from 'react';",
    "import { ThemeContext } from './context.ts';",
    '',
    'export function Badge() {',
    '  return <span data-badge>{useContext(ThemeContext)}</span>;',
    '}',
    '',
    'export default function Layout({ children }: PropsWithChildren) {',
    '  return (',
    '    <ThemeContext value="BOUND">',
    '      <div data-theme="context">{children}</div>',
    '    </ThemeContext>',
    '  );',
    '}',
    '',
  ].join('\n'),
  'src/context.ts': [
    "import { createContext } from 'react';",
    '',
    "export const ThemeContext = createContext('MISSING');",
    '',
  ].join('\n'),
});

await writePage(
  [
    "import { Badge } from 'theme-context';",
    '',
    '# Page',
    '',
    '<Badge />',
    '',
  ].join('\n'),
);

const identity = await renderTheme();

if (
  !identity.includes('data-badge="true"') ||
  !identity.includes('BOUND') ||
  identity.includes('MISSING')
) {
  throw new Error('Layout 与正文组件未共享同一个主题模块实例。');
}

// 主题根入口的条件导出：Layout 与正文包名导入共享同一份主题模块。
await useTheme('theme-conditional');

const conditionalEntry = (kind: string) =>
  [
    `import { type PropsWithChildren, createContext, useContext } from 'react';`,
    ``,
    `const ThemeContext = createContext('MISSING_${kind.toUpperCase()}');`,
    ``,
    `export function Badge() {`,
    `  return <span data-badge>{useContext(ThemeContext)}</span>;`,
    `}`,
    ``,
    `export default function Layout({ children }: PropsWithChildren) {`,
    `  return (`,
    `    <ThemeContext value="BOUND">`,
    `      <div data-theme="conditional">{children}</div>`,
    `    </ThemeContext>`,
    `  );`,
    `}`,
    ``,
  ].join('\n');

await writeTheme(
  'theme-conditional',
  { browser: './browser.tsx', default: './runtime.tsx' },
  {
    'runtime.tsx': conditionalEntry('runtime'),
    'browser.tsx': conditionalEntry('browser'),
  },
);

await writePage(
  [
    "import { Badge } from 'theme-conditional';",
    '',
    '# Page',
    '',
    '<Badge />',
    '',
  ].join('\n'),
);

const conditional = await createBuild(root);

if (!(await renderHtml(conditional)).includes('BOUND')) {
  throw new Error('条件导出主题的 Layout 与正文组件未共享同一个主题模块。');
}

const clientCode = (
  await Promise.all(
    [...conditional.files.entries()]
      .filter(([path]) => path.startsWith('_phyllo/') && path.endsWith('.js'))
      .map(async ([, value]) =>
        typeof value === 'string' ? value : await value.text(),
      ),
  )
).join('\n');

if (!clientCode.includes('MISSING_BROWSER')) {
  throw new Error('浏览器产物未使用主题的 browser 条件入口。');
}

if (clientCode.includes('MISSING_RUNTIME')) {
  throw new Error('浏览器产物同时包含主题的运行时入口，模块实例分裂。');
}

// 原生打包器的实际输入模块与目标条件一致。
const targetEntry = join(root, 'theme-conditional-entry.ts');

await write(targetEntry, "export { Badge } from 'theme-conditional';\n");

for (const [target, expected] of [
  ['browser', 'browser.tsx'],
  ['bun', 'runtime.tsx'],
] as const) {
  const result = await Bun.build({
    entrypoints: [targetEntry],
    target,
    metafile: true,
  });

  const inputs = Object.keys(result.metafile?.inputs ?? {});

  if (!inputs.some(input => input.endsWith(expected))) {
    throw new Error(`${target} 目标未选择主题的 ${expected} 入口。`);
  }

  if (
    inputs.some(input =>
      input.endsWith(
        expected === 'browser.tsx' ? 'runtime.tsx' : 'browser.tsx',
      ),
    )
  ) {
    throw new Error(`${target} 目标同时包含两个主题入口。`);
  }
}

// 只修改 JS 导入的 SVG，开发媒体地址随重建更新并与生产一致。
await useTheme('theme-asset');

await writeTheme('theme-asset', 'src/index.tsx', {
  'src/index.tsx': [
    "import icon from './icon.svg';",
    "import type { PropsWithChildren } from 'react';",
    '',
    'export default function Layout({ children }: PropsWithChildren) {',
    '  return (',
    '    <div data-theme="asset">',
    '      <img src={icon} data-icon />',
    '      {children}',
    '    </div>',
    '  );',
    '}',
    '',
  ].join('\n'),
  'src/icon.svg': '<svg><!--one--></svg>\n',
});

const assetFirst = await createBuild(root, { development: true });
const [firstUrl] =
  /\/_phyllo\/media\/[a-z0-9]+\.svg/.exec(await renderHtml(assetFirst)) ?? [];

if (firstUrl === undefined) {
  throw new Error('开发构建未生成主题图片地址。');
}

await Bun.sleep(10);

await write(
  join(nodeModules, 'theme-asset/src/icon.svg'),
  '<svg><!--two--></svg>\n',
);

const assetSecond = await createBuild(root, {
  development: true,
  previous: assetFirst,
});
const [secondUrl] =
  /\/_phyllo\/media\/[a-z0-9]+\.svg/.exec(await renderHtml(assetSecond)) ?? [];
const [prodUrl] =
  /\/_phyllo\/media\/[a-z0-9]+\.svg/.exec(await renderTheme(false)) ?? [];

if (secondUrl === undefined || secondUrl === firstUrl) {
  throw new Error('单独修改主题图片后开发媒体地址未更新。');
}

if (prodUrl !== secondUrl) {
  throw new Error('开发与生产的主题图片地址不一致。');
}

// 依赖目录内的 .mjs 与 .mts 入口按原生语义加载。
await useTheme('theme-mjs');

await writeTheme('theme-mjs', 'src/index.mjs', {
  'src/index.mjs': jsLayout('mjs'),
});

if (!(await renderTheme()).includes('data-theme="mjs"')) {
  throw new Error('.mjs 主题未渲染。');
}

await useTheme('theme-mts');

await writeTheme('theme-mts', 'src/index.mts', {
  'src/index.mts': tsLayout('mts'),
});

if (!(await renderTheme()).includes('data-theme="mts"')) {
  throw new Error('.mts 主题未渲染。');
}

// 符号链接到站点外的本地主题保持原生加载。

await write(
  join(root, 'theme-local/package.json'),
  JSON.stringify({
    name: 'theme-local',
    type: 'module',
    exports: './src/index.tsx',
  }),
);
await write(join(root, 'theme-local/src/index.tsx'), tsxLayout('local'));
await symlink(join(root, 'theme-local'), join(nodeModules, 'theme-local'));
await useTheme('theme-local');

if (!(await renderTheme()).includes('data-theme="local"')) {
  throw new Error('本地主题未渲染。');
}

// 依赖目录内的主题：浏览器字段映射与原生构建一致。
await useTheme('theme-nm');

const icon = '<svg viewBox="0 0 16 16" />';

await writeTheme(
  'theme-nm',
  'src/index.tsx',
  {
    'src/index.tsx': ["import './runtime.js';", tsxLayout('nm')].join('\n'),
    'src/runtime.js': "globalThis.__runtimeSource = 'RUNTIME_SOURCE';\n",
    'src/runtime.browser.js': [
      "import icon from './icon.svg';",
      "globalThis.__runtimeSource = 'BROWSER_SOURCE' + icon;",
    ].join('\n'),
    'src/icon.svg': icon,
  },
  { './src/runtime.js': './src/runtime.browser.js' },
);

const native = await Bun.build({
  entrypoints: [join(nodeModules, 'theme-nm/src/index.tsx')],
  target: 'browser',
});

const [nativeOutput] = native.outputs;

if (!nativeOutput) {
  throw new Error('主题的原生浏览器构建未生成入口。');
}
const nativeCode = await nativeOutput.text();

if (
  !nativeCode.includes('BROWSER_SOURCE') ||
  nativeCode.includes('RUNTIME_SOURCE')
) {
  throw new Error('原生浏览器构建未按 browser 字段选择主题源码。');
}

// 站点外主题的监听范围：已安装主题不监听，本地主题保持原生监听。

for (const [name, directory, marker] of [
  ['theme-hoisted', join(outer, 'node_modules/theme-hoisted'), 'HOISTED_ONE'],
  ['theme-external', join(outer, 'theme-external'), 'EXTERNAL_ONE'],
] as const) {
  await write(
    join(directory, 'package.json'),
    JSON.stringify({ name, type: 'module', exports: './src/index.tsx' }),
  );
  await write(join(directory, 'src/index.tsx'), tsxLayout(marker));
  await symlink(directory, join(nodeModules, name));
}

const metadata = join(root, 'content/project.json');
const logo = join(root, 'content/logo.svg');

await write(metadata, JSON.stringify({ name: 'Phyllo' }));
await write(logo, '<svg />');

await writePage(
  [
    "import project from './project.json';",
    '',
    '# {project.name}',
    '',
    '![Logo](./logo.svg)',
    '',
  ].join('\n'),
);

const server = await dev(root, { port: 0 });

try {
  const pageUrl = new URL('/page', server.url);
  const page = await waitFor(server.url, '/page', 200);
  const bundle = await waitFor(server.url, clientEntry(page), 200);

  if (!bundle.includes('BROWSER_SOURCE') || bundle.includes('RUNTIME_SOURCE')) {
    throw new Error('开发客户端产物未按 browser 字段选择主题源码。');
  }

  // MDX 的直接导入和 Markdown 引用都应同步到页面与客户端。
  await write(metadata, JSON.stringify({ name: 'Phyllo Docs' }));
  await checkPage(server.url, 'Phyllo Docs');

  const image = '<svg viewBox="0 0 24 24" />';
  const filename = `${hash(image).toString(16)}.svg`;

  await write(logo, image);
  await checkPage(server.url, filename);

  // 只有浏览器入口使用的图片在正文重建后仍可访问，切换主题后失效。
  const iconUrl = new URL(
    `/_phyllo/media/${hash(icon).toString(16)}.svg`,
    server.url,
  );

  if ((await (await fetch(iconUrl)).text()) !== icon) {
    throw new Error('正文重建后应保留浏览器入口的图片。');
  }

  // 站点外的已安装主题：不监听，服务端与客户端保持一致。
  await useTheme('theme-hoisted');
  await checkPage(server.url, 'HOISTED_ONE');

  if ((await fetch(iconUrl)).status !== 404) {
    throw new Error('切换主题后不应再提供旧主题的图片。');
  }

  await Bun.sleep(10);

  await write(
    join(outer, 'node_modules/theme-hoisted/src/index.tsx'),
    tsxLayout('HOISTED_TWO'),
  );
  await Bun.sleep(2000);

  const hoistedPage = await (
    await fetch(pageUrl, {
      signal: AbortSignal.timeout(20_000),
    })
  ).text();
  const hoistedBundle = await waitFor(
    server.url,
    clientEntry(hoistedPage),
    200,
  );

  if (
    hoistedPage.includes('HOISTED_TWO') ||
    hoistedBundle.includes('HOISTED_TWO')
  ) {
    throw new Error('站点外的已安装主题不应被开发服务监听。');
  }

  // 站点外的本地主题：保持原生监听，页面与客户端都更新。
  await write(
    join(outer, 'theme-external/src/index.tsx'),
    'export default function Layout() { return <div>',
  );
  await useTheme('theme-external');
  await waitFor(server.url, '/page', 500);

  // 新主题首次编译失败后，仅修主题源码即可恢复。
  await write(
    join(outer, 'theme-external/src/index.tsx'),
    tsxLayout('EXTERNAL_ONE'),
  );
  await waitFor(server.url, '/page', 200, 'EXTERNAL_ONE');

  await Bun.sleep(10);

  await write(
    join(outer, 'theme-external/src/index.tsx'),
    tsxLayout('EXTERNAL_TWO'),
  );

  await checkPage(server.url, 'EXTERNAL_TWO');
} finally {
  await server.stop();
}

// 站点内主题包与输出目录重叠：构建失败，主题资源与已有产物保留。
const conflictTheme = join(root, 'conflict-theme');

await write(
  join(conflictTheme, 'package.json'),
  JSON.stringify({
    name: 'theme-conflict',
    type: 'module',
    exports: './src/index.tsx',
  }),
);

await write(join(conflictTheme, 'src/index.tsx'), tsxLayout('conflict'));
await write(join(conflictTheme, 'media/icon.svg'), '<svg></svg>\n');
await write(join(conflictTheme, 'media/existing.txt'), 'existing\n');
await symlink(conflictTheme, join(nodeModules, 'theme-conflict'));

await write(
  join(root, 'phyllo.config.ts'),
  "export default { theme: 'theme-conflict', outdir: 'conflict-theme/media' };\n",
);

await rejects(
  createBuild(root, { development: true }),
  /outdir must not overlap the theme package\./,
  '输出目录与站点内主题包重叠时必须报错。',
);

for (const path of ['media/icon.svg', 'media/existing.txt']) {
  if (!(await file(join(conflictTheme, path)).exists())) {
    throw new Error(`冲突报错后主题资源被删除：${path}`);
  }
}

// 主题包内的示例站点输出不受保护规则影响。
const exampleTheme = join(root, 'example-theme');
const exampleSite = join(exampleTheme, 'example');

await write(
  join(exampleTheme, 'package.json'),
  JSON.stringify({
    name: 'theme-example',
    type: 'module',
    exports: './src/index.tsx',
  }),
);

await write(join(exampleTheme, 'src/index.tsx'), tsxLayout('example'));

await write(
  join(exampleSite, 'phyllo.config.ts'),
  "export default { theme: 'theme-example' };\n",
);

await write(
  join(exampleSite, 'content/page.mdx'),
  ['# Example', '', 'EXAMPLE_BODY', ''].join('\n'),
);

const exampleModules = join(exampleSite, 'node_modules');

await linkRuntime(exampleModules);
await symlink(exampleTheme, join(exampleModules, 'theme-example'));

const example = await createBuild(exampleSite, { development: true });

if (!(await renderHtml(example)).includes('data-theme="example"')) {
  throw new Error('主题包内的示例站点未渲染。');
}

console.log('主题来源与模块解析验证通过。');
