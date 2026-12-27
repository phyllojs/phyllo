import { realpath, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { file, type ModuleGraph } from 'bun';

import { resolvePath } from '../utils/fs';
import { isWithin, pathsOverlap } from '../utils/path';
import type { HeadTag } from 'phyllo';
import { resolveConfig, resolveHead } from './index';

/** 保留缺失的站点目录路径，开发服务可在目录创建后重试。 */
export class MissingDirectoryError extends Error {
  constructor(
    kind: 'Content' | 'Static',
    readonly path: string,
  ) {
    super(`${kind} directory not found: ${path}`);
  }
}

/**
 * 解析后的站点工程信息。
 */
export interface Project {
  /** 站点根目录的绝对路径。 */
  root: string;
  /** 内容目录的绝对路径。 */
  content: string;
  /** 构建输出目录的绝对路径。 */
  outdir: string;
  /** .phyllo 工作目录，存放生成的入口、类型声明和 Bun 配置。 */
  workDir: string;
  /** 补齐默认值后的站点配置。 */
  config: ReturnType<typeof resolveConfig>;
  head: HeadTag[];
}

/**
 * 断言构建输入不在输出目录内：清理输出目录会删除这些输入。
 *
 * @param outdir - 输出目录的绝对路径。
 * @param path - 输入文件的真实路径。
 * @throws 文件位于输出目录内时抛出错误。
 */
export function assertInputOutsideOutdir(outdir: string, path: string) {
  if (isWithin(outdir, path)) {
    throw new Error(
      `Build input must not be inside the output directory: ${path}`,
    );
  }
}

/**
 * 断言构建输入都不在输出目录内。
 *
 * @param outdir - 输出目录的绝对路径。
 * @param inputs - 输入文件的绝对路径集合。
 * @throws 任一输入位于输出目录内时抛出错误。
 */
export async function assertInputsOutsideOutdir(
  outdir: string,
  inputs: Iterable<string>,
) {
  for (const input of inputs) {
    assertInputOutsideOutdir(outdir, await resolvePath(input));
  }
}

/**
 * 解析工程路径，在写入生成文件前检查配置文件和工作目录。
 *
 * @param directory - 站点根目录，默认为当前目录。
 * @returns 工程根目录、工作目录和配置文件路径。
 * @throws 配置文件不存在或工作目录不属于工程时抛出错误。
 */
export async function resolveProjectPaths(directory = '.') {
  const root = await realpath(resolve(directory));
  const workDir = await resolvePath(join(root, '.phyllo'));
  const configFile = join(root, 'phyllo.config.ts');

  if (!(await file(configFile).exists())) {
    throw new Error(`Missing ${configFile}. Run phyllo init first.`);
  }

  if (workDir === root || !isWithin(root, workDir)) {
    throw new Error('.phyllo must be a separate directory inside the project.');
  }

  return { root, workDir, configFile };
}

/**
 * 读取配置、解析目录并校验工程约束。
 *
 * @param graph - 本次构建独享的配置模块图。
 * @param directory - 站点根目录，默认为当前目录。
 * @returns 解析后的站点工程信息。
 * @throws 缺少配置文件、目录不合法或内容目录不存在时抛出错误。
 */
export async function loadProject(
  graph: ModuleGraph,
  directory = '.',
): Promise<Project> {
  const { root, workDir, configFile } = await resolveProjectPaths(directory);
  const { default: value } = await graph.import<{ default: unknown }>(
    configFile,
  );
  const config = resolveConfig(value);
  const content = await resolvePath(resolve(root, config.content));
  const outdir = await resolvePath(resolve(root, config.outdir));

  if (
    content === root ||
    !isWithin(root, content) ||
    pathsOverlap(workDir, content)
  ) {
    throw new Error(
      'content must be a directory inside the project, outside .phyllo.',
    );
  }

  if (!(await stat(content, { throwIfNoEntry: false }))?.isDirectory()) {
    throw new MissingDirectoryError('Content', content);
  }
  const protectedPaths = await Promise.all(
    ['public', 'node_modules', 'themes', '.git'].map(path =>
      resolvePath(join(root, path)),
    ),
  );

  if (
    outdir === root ||
    !isWithin(root, outdir) ||
    [content, workDir, ...protectedPaths].some(path =>
      pathsOverlap(outdir, path),
    )
  ) {
    throw new Error('outdir must be a separate directory inside the project.');
  }

  return { root, content, outdir, workDir, config, head: resolveHead(config.head) };
}
