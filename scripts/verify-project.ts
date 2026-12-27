import { join } from 'node:path';

import { resolveConfig } from '../packages/core/src/config';
import type { Project } from '../packages/core/src/config/project';

/** 验证编译器使用的最小工程。 */
export function verifyProject(root: string): Project {
  return {
    root,
    content: join(root, 'content'),
    outdir: join(root, 'dist'),
    workDir: join(root, '.phyllo'),
    config: resolveConfig({
      theme: 'phyllo-theme-verify',
      markdown: { highlight: false },
    }),
  };
}
