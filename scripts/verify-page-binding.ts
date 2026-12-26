import { deepEqual, ok } from 'node:assert/strict';
import { cp, mkdtempDisposable, realpath, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { write } from 'bun';

import { createBuild } from '../packages/core/src/build';
import { resolveSiteRuntime } from '../packages/core/src/build/plugin';
import { bundle } from '../packages/core/src/utils/module';

/** 站点独立安装 phyllo，主题和 core 各自依赖工作区里的另一份源码。 */
await using temp = await mkdtempDisposable(
  join(tmpdir(), 'phyllo-page-binding-'),
);
const root = await realpath(temp.path);
const modules = join(root, 'node_modules');
const source = join(import.meta.dir, '../packages/phyllo');
const installed = join(modules, 'phyllo');

await cp(join(source, 'src'), join(installed, 'src'), { recursive: true });

await cp(join(source, 'package.json'), join(installed, 'package.json'));

await symlink(join(source, 'node_modules'), join(installed, 'node_modules'));

for (const name of ['react', 'react-dom', 'phyllo-theme-docs']) {
  await symlink(
    join(import.meta.dir, '../docs/node_modules', name),
    join(modules, name),
  );
}

await write(
  join(root, 'phyllo.config.ts'),
  "export default { theme: 'phyllo-theme-docs', title: 'Example' };",
);

await write(join(root, 'content/guide.mdx'), '# Guide');

const build = await createBuild(root);
const html = build.files.get('guide.html');

ok(
  typeof html === 'string' && html.includes('<title>Guide - Example</title>'),
  '主题未读取站点和页面信息。',
);

// 从正文目录导入，检查切换到站点根目录解析后，条件入口仍与 Bun 一致。
const runtimeEntry = join(build.project.content, 'runtime-conditions.ts');

await write(
  runtimeEntry,
  [
    "export { prerender } from 'react-dom/static';",
    "export { renderToStaticMarkup } from 'react-dom/server';",
  ].join('\n'),
);

for (const target of ['browser', 'bun'] as const) {
  const options = { entrypoints: [runtimeEntry], target };
  const native = await bundle(options);
  const resolved = await bundle({
    ...options,
    plugins: [
      {
        name: 'phyllo',
        setup: builder => resolveSiteRuntime(builder, root),
      },
    ],
  });

  deepEqual(
    new Set(resolved.inputs),
    new Set(native.inputs),
    `${target} 目标的 react-dom 入口与 Bun 不一致。`,
  );
}

console.log('运行时入口与渲染上下文验证通过。');
