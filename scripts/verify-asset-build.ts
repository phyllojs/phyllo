import { match, ok, strictEqual } from 'node:assert/strict';
import { mkdtempDisposable, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { file, write } from 'bun';

import { build } from '../packages/core/src/build';

await using temp = await mkdtempDisposable(
  join(tmpdir(), 'phyllo-asset-build-'),
);
const root = temp.path;

await symlink(
  join(import.meta.dir, '../docs/node_modules'),
  join(root, 'node_modules'),
);

await write(
  join(root, 'phyllo.config.ts'),
  "export default { theme: 'phyllo-theme-docs', base: '/docs/' };",
);

const example = 'body { color: red; }';

await write(join(root, 'example.css'), example);

await write(
  join(root, 'icon.svg'),
  '<svg xmlns="http://www.w3.org/2000/svg"/>',
);

await write(
  join(root, 'style.css'),
  ".icon { background: url('./icon.svg'); }",
);

await write(
  join(root, 'assets.ts'),
  [
    "import './style.css';",
    "export { default as icon } from './icon.svg';",
    "export { default as url } from './example.css' with { type: 'file' };",
    "export { default as source } from './example.css' with { type: 'text' };",
  ].join('\n'),
);

await write(join(root, 'content/guide.txt'), 'Getting started');
await write(join(root, 'content/draft.txt'), 'Draft');

await write(
  join(root, 'content/index.mdx'),
  [
    "import { icon, url, source } from '../assets';",
    '',
    '<a className="icon" href={url}><img src={icon} />{source}</a>',
    '',
    '[下载指南][guide]',
    '',
    '[guide]: ./guide.txt',
    '[draft]: ./draft.txt',
  ].join('\n'),
);

const { files, outdir } = await build(root);
const html = await file(join(outdir, 'index.html')).text();
const icon = files.find(name => name.endsWith('.svg'));

ok(icon && html.includes(`src="/docs/${icon}"`), '图片应指向已发布的文件。');
ok(html.includes(example), '文本导入应保留 CSS 源码。');

const attachments = files.filter(name => name.endsWith('.txt'));
const [guide] = attachments;

strictEqual(attachments.length, 1, '应只发布引用的附件。');
ok(guide && html.includes(`href="/docs/${guide}"`));
strictEqual(await file(join(outdir, guide)).text(), 'Getting started');

const styles = files.filter(name => name.endsWith('.css'));
const download = styles.find(name => name.startsWith('_phyllo/example-'));
const sheet = styles.find(name => name.startsWith('_phyllo/client-'));

ok(download && html.includes(`href="/docs/${download}"`));
strictEqual(await file(join(outdir, download)).text(), example);
strictEqual(styles.length, 2, '应只发布入口样式和下载文件。');
ok(sheet && html.includes(`rel="stylesheet" href="/docs/${sheet}"`));
strictEqual(html.match(/rel="stylesheet"/g)?.length, 1);

match(
  await file(join(outdir, sheet)).text(),
  /\.icon\{[^}]*data:image\/svg\+xml/,
);
console.log('构建资源验证通过。');
