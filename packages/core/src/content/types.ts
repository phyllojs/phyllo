import { join } from 'node:path';

import type { Project } from '../config/project';
import { writeIfChanged } from '../utils/fs';
import type { ContentPaths } from './paths';

/** 将页面路径或目录名写成类型成员。 */
function typeMembers(paths: Iterable<string>) {
  return Array.from(paths, path => `    ${JSON.stringify(path)}: true;`);
}

/**
 * 生成 .phyllo/types.d.ts 的声明内容。
 *
 * @param paths - 已通过冲突检查的页面路由。
 * @returns 供 `phyllo sync` 写入的声明文本。
 */
export function createTypeSource({ byFile, routes }: ContentPaths): string {
  const directories = new Set<string>();

  for (const file of byFile.keys()) {
    for (
      let end = file.indexOf('/');
      end >= 0;
      end = file.indexOf('/', end + 1)
    ) {
      directories.add(file.slice(0, end));
    }
  }

  return [
    '// 由 Phyllo 自动生成，请勿编辑。',
    "import 'phyllo';",
    '',
    "declare module 'phyllo' {",
    '  interface ContentPages {',
    ...typeMembers(routes),
    '  }',
    '',
    '  interface ContentDirectories {',
    ...typeMembers([...directories].sort()),
    '  }',
    '}',
    '',
  ].join('\n');
}

/**
 * 写入当前站点的页面路径和内容目录类型。
 *
 * @param project - 解析后的站点工程信息。
 * @param paths - 已通过冲突检查的页面路由。
 * @returns 声明文件路径。
 */
export async function writeTypes(
  project: Project,
  paths: ContentPaths,
): Promise<string> {
  const filename = join(project.workDir, 'types.d.ts');

  await writeIfChanged(filename, createTypeSource(paths));

  return filename;
}
