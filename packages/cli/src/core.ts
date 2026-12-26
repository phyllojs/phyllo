import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { resolveSync } from 'bun';

const CORE = '@phyllo/core';

/** 进入站点根目录，再加载站点安装的核心包。 */
export function enterSite(
  directory = '.',
): Promise<typeof import('@phyllo/core')> {
  process.chdir(directory);

  const root = process.cwd();
  const paths = createRequire(join(root, 'package.json')).resolve.paths(CORE);

  // 没有 node_modules 时 Bun 可能从全局缓存加载包。工作区依赖也可以安装在上级目录。
  if (!paths?.some(path => existsSync(join(path, CORE)))) {
    throw new Error(
      `Cannot find ${CORE} in ${root}. Run bun install in the site directory.`,
    );
  }
  return import(resolveSync(CORE, root));
}
