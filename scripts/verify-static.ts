import { deepEqual, ok } from 'node:assert/strict';
import { mkdtempDisposable, readFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { build as bundle, write } from 'bun';

import { build } from '../packages/core/src/build';

await using temp = await mkdtempDisposable(join(tmpdir(), 'phyllo-static-'));
const root = temp.path;
const demo = join(root, 'demo');
const demoDist = join(demo, 'dist');
const site = join(root, 'site');
const entry = join(demo, 'index.html');

await write(
  entry,
  ['<!doctype html>', '<script type="module" src="./demo.ts"></script>'].join(
    '\n',
  ),
);

await write(
  join(demo, 'demo.ts'),
  'document.body.textContent = "Hello world";\n',
);

const { outputs } = await bundle({ entrypoints: [entry], outdir: demoDist });

ok(outputs.some(output => output.path === join(demoDist, 'index.html')));

await write(join(site, 'content/index.md'), '# 文档\n');

await symlink(
  join(import.meta.dir, '../docs/node_modules'),
  join(site, 'node_modules'),
  'dir',
);

await write(
  join(site, 'phyllo.config.ts'),
  "export default { theme: 'phyllo-theme-docs', static: { '/demo/': '../demo/dist' } };\n",
);

const { outdir } = await build(site);

for (const { path } of outputs) {
  const name = relative(demoDist, path);

  deepEqual(await readFile(join(outdir, 'demo', name)), await readFile(path));
}

console.log('静态文件原样发布验证通过。');
