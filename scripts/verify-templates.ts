import { equal, match, notEqual, ok } from 'node:assert/strict';
import { mkdtempDisposable, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { $, file, Glob, semver, write } from 'bun';

// CLI、站点和主题分别安装，避免从上级目录解析到其他工程的依赖。
await using temp = await mkdtempDisposable(join(tmpdir(), 'phyllo-templates-'));
const cli = join(temp.path, 'cli');
const site = join(temp.path, 'site');
const theme = join(temp.path, 'example');
const repo = join(import.meta.dir, '..');
const overrides: Record<string, string> = {};
const versions = new Map<string, string>();

for await (const path of new Glob('{packages,themes}/*/package.json').scan({
  cwd: repo,
  absolute: true,
})) {
  const { name, version } = await file(path).json();
  const archive =
    await $`bun pm pack --ignore-scripts --quiet --destination ${temp.path}`
      .cwd(dirname(path))
      .text();

  versions.set(name, version);
  overrides[name] = `file:${archive.trim()}`;
}

// overrides 会绕过版本解析，Bun 又会把 latest 等标签当作通配范围。
function checkRange(name: string, range: string) {
  const version = versions.get(name);

  ok(
    version &&
      /^\^\d+\.\d+\.\d+$/.test(range) &&
      semver.satisfies(version, range),
    `${name} 的模板版本范围 ${range} 不匹配 ${version}`,
  );
}

await write(
  join(cli, 'package.json'),
  JSON.stringify({
    dependencies: { '@phyllo/cli': overrides['@phyllo/cli'] },
    overrides: { 'create-phyllo': overrides['create-phyllo'] },
  }),
);

await $`bun install`.cwd(cli);
await $`bun run phyllo init ${site} --theme phyllo-theme-docs`.cwd(cli);
await $`bun run phyllo theme ${theme}`.cwd(cli);

const siteFile = file(join(site, 'package.json'));
const themeFile = file(join(theme, 'package.json'));
const sitePackage = await siteFile.json();
const themePackage = await themeFile.json();

checkRange('phyllo', sitePackage.dependencies.phyllo);
checkRange('phyllo-theme-docs', sitePackage.dependencies['phyllo-theme-docs']);
checkRange('@phyllo/cli', sitePackage.devDependencies['@phyllo/cli']);
checkRange('@phyllo/core', sitePackage.devDependencies['@phyllo/core']);
checkRange('phyllo', themePackage.peerDependencies.phyllo);
equal(themePackage.name, 'phyllo-theme-example');

await siteFile.write(JSON.stringify({ ...sitePackage, overrides }));
await themeFile.write(JSON.stringify({ ...themePackage, overrides }));

// 独立主题不运行 sync，也能导入 MDX 组件和 frontmatter。
await write(join(theme, 'src/intro.mdx'), '# Introduction');

await write(
  join(theme, 'src/check.tsx'),
  [
    "import Intro, { frontmatter } from './intro.mdx';",
    '',
    'export const element = <Intro components={{ h1: "h2" }} />;',
    '// @ts-expect-error 自定义字段需要先判断类型。',
    'export const author: string = frontmatter.author;',
  ].join('\n'),
);

await $`bun install`.cwd(theme);
await $`bun run typecheck --skipLibCheck false`.cwd(theme);
await $`bun install`.cwd(site);

// 验证子路径部署，以及从站点外运行时配置中的相对路径。
const siteConfig = join(site, 'phyllo.config.ts');

await rename(siteConfig, join(site, 'site.ts'));
await write(
  siteConfig,
  [
    "import site from './site';",
    "export default { ...site, base: '/docs/' };",
    "await Bun.file('./content/index.mdx').text();",
  ].join('\n'),
);

// 站点同时使用首页的 frontmatter 和 sync 生成的文章路由类型。
await write(
  join(site, 'content/check.ts'),
  [
    "import { type ContentPagePath, type HeadConfig, usePage, usePages } from 'phyllo';",
    "import { frontmatter } from './index.mdx';",
    '',
    'export const nav = frontmatter.nav;',
    '',
    'export function useCurrentArticle() {',
    '  const pages = new Map(usePages().map(page => [page.path, page]));',
    '  return pages.get(usePage().path);',
    '}',
    '',
    "export const path: ContentPagePath = '/getting-started';",
    'type Article = ReturnType<typeof usePages>[number];',
    "export const url: Article['url'] = '/docs/getting-started';",
    '// @ts-expect-error 文章路由不含部署前缀。',
    "export const deployed: Article['path'] = '/docs/getting-started';",
    '',
    "const src = '/analytics.js';",
    "const textContent = 'init()';",
    'export const head: HeadConfig = { script: [{ src }, { textContent }] };',
    '// @ts-expect-error 脚本必须指定来源。',
    'export const missing: HeadConfig = { script: [{}] };',
    '// @ts-expect-error 同一个脚本不能同时指定外部地址和内联代码。',
    'export const mixed: HeadConfig = { script: [{ src, textContent }] };',
    "const script = { textContent, innerHTML: 'init()' };",
    '// @ts-expect-error 通过变量传入脚本也不能使用 innerHTML。',
    'export const invalid: HeadConfig = { script: [script] };',
  ].join('\n'),
);

await $`bun run sync`.cwd(site);
await $`bun run typecheck --skipLibCheck false`.cwd(site);
await $`bun run build`.cwd(site);

const home = await file(join(site, 'dist/index.html')).text();
const links = new Set<string>();

new HTMLRewriter()
  .on('main a[href]', {
    element(link) {
      links.add(link.getAttribute('href')!);
    },
  })
  .transform(home);

ok(links.has('/docs/getting-started'), '首页的文章链接缺少部署前缀');
ok(await file(join(site, 'dist/getting-started.html')).exists());

await $`bun run phyllo sync ../site`.cwd(cli);
await $`bun run phyllo build ../site`.cwd(cli);

// 历史 npm 包名可以包含单引号，第三方主题不使用文档主题的导航。
const legacy = join(temp.path, 'legacy');
const name = "phyllo-theme-example's";

await $`bun run phyllo init ${legacy} --theme ${name}`.cwd(cli);

const { default: config } = await import(join(legacy, 'phyllo.config.ts'));
const manifest = await file(join(legacy, 'package.json')).json();

equal(config.theme, name);
equal(manifest.dependencies[name], 'latest');
equal(await file(join(legacy, 'content/index.mdx')).text(), '');

// 已安装依赖的站点不能替另一个站点提供核心包。
const result = await $`bun run phyllo sync ${legacy}`
  .cwd(site)
  .nothrow()
  .quiet();

notEqual(result.exitCode, 0);
match(result.stderr.toString(), /Cannot find @phyllo\/core/);
console.log('站点与主题模板验证通过。');
