import { deepEqual, ok, rejects, strictEqual } from 'node:assert/strict';
import {
  mkdir,
  mkdtempDisposable,
  readdir,
  realpath,
  rm,
  symlink,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { build, file, write } from 'bun';

import { build as buildSite, createBuild } from '../packages/core/src/build';
import { writeOutput } from '../packages/core/src/build/output';
import { contentPlugin } from '../packages/core/src/build/plugin';
import { scanContent } from '../packages/core/src/content';
import { createCompiler } from '../packages/core/src/content/compile';
import { contentPaths } from '../packages/core/src/content/paths';
import { sync } from '../packages/core/src/content/sync';
import { verifyProject } from './verify-project';

function expectIncludes(
  name: string,
  text: string,
  values: readonly string[],
) {
  for (const value of values) {
    ok(text.includes(value), `${name}缺少：${value}`);
  }
}

await using temp = await mkdtempDisposable(join(tmpdir(), 'phyllo-symlinks-'));
const root = await realpath(temp.path);
const content = join(root, 'content');
const source = join(root, 'shared/source');

/**
 * 写出被链接的文章组与包配置。
 *
 * @param directory - 文章组的真实目录。
 */
async function writeArticles(directory: string) {
  await write(
    join(directory, 'package.json'),
    JSON.stringify({
      name: 'shared-source',
      type: 'module',
      imports: { '#settings': './settings.ts' },
      browser: { './runtime.js': './runtime.browser.js' },
    }),
  );

  await write(
    join(directory, 'article.mdx'),
    [
      "import runtime from './runtime.js';",
      "import Note from './note.mdx';",
      "import Panel from './Panel';",
      "import PanelJs from './PanelJs.js';",
      "import Panels from './panels';",
      "import Hidden from './.fragments/hidden.mdx';",
      '',
      '{runtime}',
      '',
      '[Own](./own.md)',
      '',
      '<Note />',
      '<Panel />',
      '<PanelJs />',
      '<Panels />',
      '<Hidden />',
      '',
    ].join('\n'),
  );

  await write(
    join(directory, 'PanelJs.tsx'),
    [
      "import Note from './note.mdx';",
      '',
      'export default function PanelJs() {',
      '  return (',
      '    <>',
      '      PANEL_JS_ENTRY',
      '      <Note />',
      '    </>',
      '  );',
      '}',
      '',
    ].join('\n'),
  );

  await write(
    join(directory, 'Panel.tsx'),
    [
      "import Note from './note.mdx';",
      '',
      'export default function Panel() {',
      '  return <Note />;',
      '}',
      '',
    ].join('\n'),
  );

  await write(
    join(directory, 'panels/index.tsx'),
    [
      "import Deep from './deep.mdx';",
      '',
      'export default function Panels() {',
      '  return <Deep />;',
      '}',
      '',
    ].join('\n'),
  );

  await write(join(directory, 'note.mdx'), '[Nested](./nested.md)\n');

  await write(join(directory, 'panels/deep.mdx'), '[Deep](./deep-target.md)\n');
  await write(join(directory, 'own.md'), '# own\n');
  await write(join(directory, 'nested.md'), '# nested\n');
  await write(join(directory, 'panels/deep-target.md'), '# deep\n');
  await write(join(directory, 'hidden-target.md'), '# hidden target\n');
  await write(join(directory, 'pic.svg'), '<svg></svg>');

  await write(
    join(directory, '.fragments/hidden.mdx'),
    [
      'HIDDEN_ENTRY',
      '',
      '[Hidden](../hidden-target.md)',
      '',
      '![Pic](../pic.svg)',
      '',
    ].join('\n'),
  );

  await write(
    join(directory, 'runtime.js'),
    "export default 'RUNTIME_ENTRY';\n",
  );

  await write(
    join(directory, 'runtime.browser.js'),
    "export default 'BROWSER_ENTRY';\n",
  );

  await write(join(directory, 'settings.ts'), "export default 'SCOPE-OK';\n");

  await write(
    join(directory, 'scope.mdx'),
    ["import settings from '#settings';", '', '{settings}', ''].join('\n'),
  );
}

/**
 * 按给定页面单独打包并返回产物代码。
 *
 * @param page - 页面逻辑路径。
 * @param target - 打包目标。
 * @returns 产物代码。
 * @throws 打包失败时抛出错误。
 */
async function bundle(page: string, target: 'bun' | 'browser') {
  const project = verifyProject(root);
  const { directories, files } = await scanContent(project.content);
  const entry = `${page}.entry.ts`;

  await write(entry, `export { default } from ${JSON.stringify(page)};\n`);

  const { outputs } = await build({
    entrypoints: [entry],
    target,
    plugins: [
      contentPlugin({
        project,
        compile: createCompiler(project, contentPaths(files).byFile),
        files: new Map(),
        directories,
      }),
    ],
  });

  const [output] = outputs;

  if (!output) {
    throw new Error(`${page} 在 ${target} 目标没有产物。`);
  }
  return output.text();
}

/**
 * 不经 Phyllo 插件打包相同来源的相对导入，作为浏览器字段映射的原生对照。
 *
 * @param target - 打包目标。
 * @returns 产物代码。
 * @throws 打包失败时抛出错误。
 */
async function nativeBundle(target: 'bun' | 'browser') {
  const entry = join(source, 'control.ts');

  await write(entry, "export { default } from './runtime.js';\n");

  const { outputs } = await build({ entrypoints: [entry], target });
  const [output] = outputs;

  if (!output) {
    throw new Error(`原生 ${target} 目标没有产物。`);
  }
  return output.text();
}

function expectChoice(
  name: string,
  code: string,
  expected: string,
  other: string,
) {
  if (!code.includes(expected) || code.includes(other)) {
    throw new Error(`${name}未按原生解析选择 ${expected}`);
  }
}

async function expectDuplicateError(
  directory: string,
  paths: readonly string[],
) {
  await rejects(scanContent(join(directory, 'content')), error => {
    expectIncludes('重复链接错误', String(error), paths);

    return true;
  });
}

function summarizeError(error: unknown) {
  const parts = [String(error)];
  const aggregate = error as { errors?: unknown[]; logs?: unknown[] };

  for (const item of [...(aggregate.errors ?? []), ...(aggregate.logs ?? [])]) {
    parts.push((item as { message?: string }).message ?? String(item));
  }
  return parts.join('\n');
}

await mkdir(source, { recursive: true });
await mkdir(content, { recursive: true });

// 各临时站点共用上级目录的依赖，模拟工作区提升安装。
await symlink(
  join(import.meta.dir, '../docs/node_modules'),
  join(root, 'node_modules'),
);
await writeArticles(source);
await symlink(source, join(content, 'published'));
await symlink(join(source, 'own.md'), join(content, 'alias.md'));

const { files } = await scanContent(content);

if (files.includes('alias.md')) {
  throw new Error('文件符号链接不应收录。');
}

if (files.includes('published/.fragments/hidden.mdx')) {
  throw new Error('隐藏片段不应生成页面。');
}

if (!files.includes('published/article.mdx')) {
  throw new Error('目录符号链接应被跟随。');
}

const page = join(content, 'published/article.mdx');
// 同时校验逻辑路径、隐藏片段、扩展名替换和 browser 字段映射。
for (const [target, expected, other] of [
  ['bun', 'RUNTIME_ENTRY', 'BROWSER_ENTRY'],
  ['browser', 'BROWSER_ENTRY', 'RUNTIME_ENTRY'],
] as const) {
  const code = await bundle(page, target);

  expectIncludes(`别名页面（${target}）`, code, [
    '/published/own',
    '/published/nested',
    '/published/panels/deep-target',
    '/published/hidden-target',
    'PANEL_JS_ENTRY',
    'HIDDEN_ENTRY',
    '/_phyllo/media/',
  ]);
  expectChoice(`别名页面（${target}）`, code, expected, other);
  expectChoice(
    `原生对照（${target}）`,
    await nativeBundle(target),
    expected,
    other,
  );
}

// 包作用域按真实位置解析。
expectIncludes(
  '包作用域页面',
  await bundle(join(content, 'published/scope.mdx'), 'bun'),
  ['SCOPE-OK'],
);

// 普通目录中的隐藏片段与链接目录中的片段行为一致。

await write(
  join(content, 'plain/article.mdx'),
  [
    "import Note from './.fragments/note.mdx';",
    '',
    'PLAIN_ENTRY',
    '',
    '<Note />',
    '',
  ].join('\n'),
);

await write(
  join(content, 'plain/.fragments/note.mdx'),
  '[Target](../target.md)\n',
);
await write(join(content, 'plain/target.md'), '# target\n');

expectIncludes(
  '普通目录隐藏片段',
  await bundle(join(content, 'plain/article.mdx'), 'bun'),
  ['PLAIN_ENTRY', '/plain/target'],
);

// 同一真实内容出现多个链接路径时直接报错。
const internalRoot = join(root, 'reject-internal');

await mkdir(join(internalRoot, 'content/original'), { recursive: true });
await write(join(internalRoot, 'content/original/a.mdx'), '# a\n');

await symlink(
  join(internalRoot, 'content/original'),
  join(internalRoot, 'content/linked'),
);
await expectDuplicateError(internalRoot, ['linked', 'original']);

const doubleRoot = join(root, 'reject-double');

await mkdir(join(doubleRoot, 'external'), { recursive: true });
await mkdir(join(doubleRoot, 'content'), { recursive: true });
await write(join(doubleRoot, 'external/b.mdx'), '# b\n');

await symlink(join(doubleRoot, 'external'), join(doubleRoot, 'content/alpha'));
await symlink(join(doubleRoot, 'external'), join(doubleRoot, 'content/beta'));
await expectDuplicateError(doubleRoot, ['alpha', 'beta']);

// 内容根目录链接切换后，复用构建与全新构建的路由、链接与资源一致。
const reuseRoot = join(root, 'reuse-site');
const firstContent = join(reuseRoot, 'first');
const secondContent = join(reuseRoot, 'second');

await mkdir(firstContent, { recursive: true });
await mkdir(secondContent, { recursive: true });

await write(
  join(reuseRoot, 'phyllo.config.ts'),
  "export default { theme: 'phyllo-theme-docs', title: 'Reuse' };\n",
);

await write(
  join(firstContent, 'page.mdx'),
  [
    '# First',
    '',
    'FIRST_BODY',
    '',
    '[Second](./second-page.md)',
    '',
    '![Pic](./pic.svg)',
    '',
  ].join('\n'),
);
await write(join(firstContent, 'second-page.md'), '# Second\n');
await write(join(firstContent, 'pic.svg'), '<svg></svg>');

await write(
  join(secondContent, 'page.mdx'),
  [
    '# Second',
    '',
    'SECOND_BODY',
    '',
    '[First](./first-page.md)',
    '',
    '![Pic](./pic.svg)',
    '',
  ].join('\n'),
);
await write(join(secondContent, 'first-page.md'), '# First\n');
await write(join(secondContent, 'pic.svg'), '<svg></svg>');
await symlink(firstContent, join(reuseRoot, 'content'));

const previous = await createBuild(reuseRoot, { development: true });

await rm(join(reuseRoot, 'content'), { force: true });
await symlink(secondContent, join(reuseRoot, 'content'));

const reused = await createBuild(reuseRoot, {
  development: true,
  previous,
});
const fresh = await createBuild(reuseRoot, { development: true });
const resources = { styles: [], scripts: [], head: [] };
const reusedHtml = await reused.render('/page', resources);
const freshHtml = await fresh.render('/page', resources);

if (
  [...reused.routes.keys()].sort().join('|') !==
  [...fresh.routes.keys()].sort().join('|')
) {
  throw new Error('内容根目录切换后复用构建与全新构建的路由不一致。');
}

for (const [name, html] of [
  ['复用构建', reusedHtml],
  ['全新构建', freshHtml],
] as const) {
  if (
    !html.includes('SECOND_BODY') ||
    !html.includes('href="/first-page"') ||
    html.includes('FIRST_BODY')
  ) {
    throw new Error(`${name}未按新的内容根目录生成页面与链接。`);
  }
}

const assetPattern = /\/_phyllo\/media\/[a-z0-9]+\.svg/;
const [reusedAsset] = assetPattern.exec(reusedHtml) ?? [];
const [freshAsset] = assetPattern.exec(freshHtml) ?? [];

if (reusedAsset === undefined || reusedAsset !== freshAsset) {
  throw new Error('内容根目录切换后复用构建与全新构建的资源地址不一致。');
}

// 链接目录根目录没有文章：祖先映射仍覆盖隐藏片段，链接按逻辑路径生成。
const siblingRoot = join(root, 'sibling-site');

await mkdir(join(siblingRoot, 'shared/posts'), { recursive: true });
await mkdir(join(siblingRoot, 'shared/.fragments'), { recursive: true });
await mkdir(join(siblingRoot, 'content'), { recursive: true });

await write(
  join(siblingRoot, 'phyllo.config.ts'),
  "export default { theme: 'phyllo-theme-docs', title: 'Sibling' };\n",
);

await write(
  join(siblingRoot, 'shared/posts/article.mdx'),
  ["import Note from '../.fragments/note.mdx';", '', '<Note />', ''].join('\n'),
);
await write(join(siblingRoot, 'shared/posts/target.md'), '# Target\n');

await write(
  join(siblingRoot, 'shared/.fragments/note.mdx'),
  '[Target](../posts/target.md)\n',
);

await symlink(
  join(siblingRoot, 'shared'),
  join(siblingRoot, 'content/published'),
);

// 链接目录内的文章也按站点路径判重，正文语法错误不能掩盖冲突。
const duplicate = join(siblingRoot, 'shared/posts/article/index.mdx');
const conflict = /Duplicate content route \/published\/posts\/article:/;

await write(duplicate, '<unclosed');
await rejects(sync(siblingRoot), conflict);
await rejects(buildSite(siblingRoot), conflict);
await rm(duplicate);

const sibling = await createBuild(siblingRoot, { development: true });
const siblingHtml = await sibling.render('/published/posts/article', resources);

if (!siblingHtml.includes('href="/published/posts/target"')) {
  throw new Error('链接根目录没有文章时，隐藏片段未按逻辑路径还原链接。');
}

// 普通链接目录仍可通过完整构建生成产物。
const siblingBuild = await buildSite(siblingRoot);

if (
  siblingBuild.pages < 1 ||
  !(await file(join(siblingRoot, 'dist/published/posts/article.html')).exists())
) {
  throw new Error('普通链接目录未生成构建产物。');
}

// 输出目录包含经链接收录的内容来源：构建失败，源文件与已有产物保留。
const conflictRoot = join(root, 'outdir-site');

await mkdir(join(conflictRoot, 'content'), { recursive: true });
await mkdir(join(conflictRoot, 'dist/source'), { recursive: true });

await write(
  join(conflictRoot, 'phyllo.config.ts'),
  "export default { theme: 'phyllo-theme-docs', title: 'Conflict' };\n",
);
await write(join(conflictRoot, 'dist/source/article.md'), '# Article\n');
await write(join(conflictRoot, 'dist/existing.txt'), 'existing\n');

await symlink(
  join(conflictRoot, 'dist/source'),
  join(conflictRoot, 'content/published'),
);

await rejects(
  buildSite(conflictRoot),
  /outdir must not overlap content sources\./,
  '输出目录包含链接内容来源时必须报错。',
);

for (const path of ['dist/source/article.md', 'dist/existing.txt']) {
  if (!(await file(join(conflictRoot, path)).exists())) {
    throw new Error(`冲突报错后文件被删除：${path}`);
  }
}

// 覆盖正文、脚本和配置读取输出目录的情况，失败后保留原始输入和上一版文件。
const panel = 'export default function Panel() { return <div />; }';
const configImport = "import options from './dist/source/config.json';";
const configExport =
  "export default { theme: 'phyllo-theme-docs', title: options.title };";
const startCwd = process.cwd();

const inputs = [
  {
    label: '隐藏片段',
    source: 'note.mdx',
    body: 'Note',
    link: ['dist/source', 'content/.fragments'] as const,
    page: ["import Note from './.fragments/note.mdx';", '', '<Note />'],
  },
  {
    label: 'Markdown 图片',
    source: 'pic.svg',
    body: '<svg />',
    link: ['dist/source', 'content/media'] as const,
    page: ['![Pic](./media/pic.svg)'],
  },
  {
    label: 'JS 导入图片',
    source: 'js.svg',
    body: '<svg />',
    component: [
      "import icon from '../dist/source/js.svg';",
      'export default function Panel() { return <img src={icon} />; }',
    ],
    page: ["import Panel from '../components/Panel';", '', '<Panel />'],
  },
  {
    label: '脚本导入',
    source: 'Panel.tsx',
    body: panel,
    page: ["import Panel from '../dist/source/Panel.tsx';", '', '<Panel />'],
  },
  {
    label: 'CSS 导入',
    source: 'style.css',
    body: 'body { color: red }',
    page: ["import '../dist/source/style.css';", '', '# Page'],
  },
  {
    label: 'JSON 导入',
    source: 'value.json',
    body: JSON.stringify({ label: 'Example' }),
    page: [
      "import value from '../dist/source/value.json';",
      '',
      '{value.label}',
    ],
  },
  {
    label: '嵌套脚本导入',
    source: 'helper.ts',
    body: "export const helper = 'Example';",
    component: [
      "import { helper } from '../dist/source/helper.ts';",
      'export default function Panel() { return <div>{helper}</div>; }',
    ],
    page: ["import Panel from '../components/Panel';", '', '<Panel />'],
  },
  {
    label: '符号链接脚本',
    source: 'Panel.tsx',
    body: panel,
    link: ['dist/source/Panel.tsx', 'linked-panel.tsx'] as const,
    page: ["import Panel from '../linked-panel.tsx';", '', '<Panel />'],
  },
  {
    label: '配置导入 JSON',
    source: 'config.json',
    body: JSON.stringify({ title: 'Config' }),
    config: [configImport, configExport],
  },
  {
    label: '配置更改工作目录',
    source: 'config.json',
    body: JSON.stringify({ title: 'Config' }),
    config: [configImport, 'process.chdir(import.meta.dir);', configExport],
  },
];

for (const { label, source, body, page, component, link, config } of inputs) {
  const site = join(root, label);
  const input = join(site, 'dist/source', source);
  const previous = join(site, 'dist/keep.txt');

  await write(input, body);
  await write(previous, 'keep');
  await write(
    join(site, 'phyllo.config.ts'),
    config?.join('\n') ?? "export default { theme: 'phyllo-theme-docs' };",
  );
  await write(join(site, 'content/page.mdx'), page?.join('\n') ?? '# Page');

  if (component) {
    await write(join(site, 'components/Panel.tsx'), component.join('\n'));
  }

  if (link) {
    const [target, path] = link;

    await symlink(join(site, target), join(site, path));
  }

  try {
    await rejects(
      buildSite(site),
      error => {
        const message = summarizeError(error);

        return (
          message.includes('must not be inside the output directory') ||
          message.includes('must not overlap content sources')
        );
      },
      label,
    );
  } finally {
    process.chdir(startCwd);
  }
  strictEqual(await file(input).text(), body, label);
  strictEqual(await file(previous).text(), 'keep', label);
}

// 隐藏目录符号链接：片段、相对文章链接与图片按逻辑路径解析。
const hiddenRoot = join(root, 'hidden-link-site');

await mkdir(join(hiddenRoot, 'content'), { recursive: true });
await mkdir(join(hiddenRoot, 'shared/fragments'), { recursive: true });

await write(
  join(hiddenRoot, 'phyllo.config.ts'),
  "export default { theme: 'phyllo-theme-docs', title: 'Hidden' };\n",
);

await write(
  join(hiddenRoot, 'content/page.mdx'),
  ["import Note from './.fragments/note.mdx';", '', '<Note />', ''].join('\n'),
);
await write(join(hiddenRoot, 'content/other.mdx'), '# Other\n');

await write(
  join(hiddenRoot, 'shared/fragments/note.mdx'),
  ['[Other](../other.mdx)', '', '![Pic](./pic.svg)', ''].join('\n'),
);

await write(join(hiddenRoot, 'shared/fragments/pic.svg'), '<svg></svg>\n');

await symlink(
  join(hiddenRoot, 'shared/fragments'),
  join(hiddenRoot, 'content/.fragments'),
);

const hidden = await createBuild(hiddenRoot, { development: true });
const hiddenHtml = await hidden.render('/page', resources);

if (
  !hiddenHtml.includes('href="/other"') ||
  !/\/_phyllo\/media\/[a-z0-9]+\.svg/.test(hiddenHtml)
) {
  throw new Error('隐藏目录链接中的片段未按逻辑路径解析链接与图片。');
}

// 类型同步也应在进入回链前报告两条冲突路径。
await symlink('.', join(hiddenRoot, 'content/loop'));

await rejects(
  sync(hiddenRoot),
  /Content directory is reachable through multiple paths: \. and loop\./,
);

// 两个链接，或原始目录与链接，同时指向同一份隐藏片段。
for (const [name, original, alias] of [
  ['duplicate', 'shared/notes', 'b/.notes'],
  ['original', 'content/.original', '.original'],
] as const) {
  const site = join(root, name);
  const notes = join(site, original);

  await write(
    join(site, 'phyllo.config.ts'),
    "export default { theme: 'phyllo-theme-docs' };",
  );
  await write(join(notes, 'note.mdx'), '[Target](../target.mdx)');

  for (const path of ['a/.notes', alias]) {
    const directory = join(site, 'content', path);

    await write(
      join(directory, '../page.mdx'),
      [`import Note from './${basename(path)}/note.mdx';`, '', '<Note />'].join(
        '\n',
      ),
    );
    await write(join(directory, '../target.mdx'), '# Target');
    if (directory !== notes) {
      await symlink(notes, directory);
    }
  }

  await rejects(createBuild(site, { development: true }), error => {
    expectIncludes('隐藏片段路径冲突', summarizeError(error), [
      'Content directory is reachable through multiple paths',
      'a/.notes',
      alias,
    ]);

    return true;
  });
}

// 未引用的断链文件链接不参与收录，正常页面仍能构建。
const brokenRoot = join(root, 'broken-link-site');

await mkdir(join(brokenRoot, 'content'), { recursive: true });

await write(
  join(brokenRoot, 'phyllo.config.ts'),
  "export default { theme: 'phyllo-theme-docs', title: 'Broken' };\n",
);
await write(join(brokenRoot, 'content/page.mdx'), '# Page\n');
await mkdir(join(brokenRoot, 'shared/source'), { recursive: true });

await write(join(brokenRoot, 'shared/source/page2.mdx'), '# Linked Page\n');

await symlink(
  join(brokenRoot, 'missing.mdx'),
  join(brokenRoot, 'content/alias.mdx'),
);

await symlink(
  join(brokenRoot, 'missing.mdx'),
  join(brokenRoot, 'shared/source/alias2.mdx'),
);

await symlink(
  join(brokenRoot, 'shared/source'),
  join(brokenRoot, 'content/linked'),
);

const broken = await createBuild(brokenRoot, { development: true });
const brokenHtml = await broken.render('/page', resources);

const linkedHtml = await broken.render('/linked/page2', resources);

if (
  !brokenHtml.includes('Page') ||
  broken.routes.has('/alias') ||
  !linkedHtml.includes('Linked Page') ||
  broken.routes.has('/linked/alias2')
) {
  throw new Error('未引用的断链文件链接阻断了构建或进入了收录。');
}

// 用上一次成功构建的站点检查失败后的保留行为。
const outputSite = join(root, 'output-site');
const config = join(outputSite, 'phyllo.config.ts');
const logo = join(outputSite, 'public/logo.svg');

await write(config, "export default { theme: 'phyllo-theme-docs' };");
await write(join(outputSite, 'content/guide.mdx'), '# Guide');
await write(logo, '<svg />');

const { outdir } = await buildSite(outputSite);
const guide = join(outdir, 'guide.html');
const original = await file(guide).text();
const before = (await readdir(outputSite)).sort();

// 静态文件在扫描后被删除，写入失败不能破坏已有产物。
const pending = await createBuild(outputSite);

await rm(logo);

await rejects(writeOutput(outdir, pending.staticFiles, pending.files), {
  code: 'ENOENT',
});
strictEqual(await file(guide).text(), original);
strictEqual(await file(join(outdir, 'logo.svg')).text(), '<svg />');

await write(join(outputSite, 'content/guide.html/api.mdx'), '# API');

await rejects(
  buildSite(outputSite),
  /Output paths conflict: guide\.html and guide\.html\/api\.html/,
);
strictEqual(await file(guide).text(), original);

await rm(join(outputSite, 'content/guide.html/api.mdx'));

await write(
  config,
  "export default { theme: 'phyllo-theme-docs', redirects: { '/Guide': '/guide' } };",
);

const upper = join(outdir, 'Guide.html');

if (await file(upper).exists()) {
  await rejects(
    buildSite(outputSite),
    /Output paths conflict on this filesystem/,
  );
  strictEqual(await file(guide).text(), original);
} else {
  await buildSite(outputSite);
  ok(await file(guide).exists());
  ok(await file(upper).exists());
}
deepEqual((await readdir(outputSite)).sort(), before, '构建残留临时目录');

console.log('符号链接与构建输出验证通过。');
