import { ModuleGraph } from 'bun';

import { assertInputsOutsideOutdir, loadProject } from '../config/project';
import { configInputs } from '../utils/module';
import { scanContent } from './index';
import { contentPaths } from './paths';
import { writeTypes } from './types';

/**
 * 只生成内容类型声明，不编译正文。
 *
 * @param directory - 站点根目录，默认为当前目录。
 * @returns 写入的文件路径。
 */
export async function sync(directory = '.'): Promise<string> {
  using graph = new ModuleGraph();
  const project = await loadProject(graph, directory);

  await assertInputsOutsideOutdir(project.outdir, configInputs(graph));

  const { files } = await scanContent(project.content);

  return writeTypes(project, contentPaths(files));
}
