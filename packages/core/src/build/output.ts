import { constants, lstatSync, renameSync } from 'node:fs';
import { copyFile, mkdir, mkdtempDisposable, open } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { file, write } from 'bun';

import { isWithin } from '../utils/path';

/** 按实际写入目录解析产物路径，禁止越界写入。 */
export function outputPath(outdir: string, path: string) {
  const target = resolve(outdir, path);

  if (target === outdir || !isWithin(outdir, target)) {
    throw new Error(`Output file escapes the output directory: ${path}`);
  }
  return target;
}

/** 开发和构建共用，页面与静态文件不能同时充当其他产物的目录。 */
export function assertOutputPaths(paths: ReadonlySet<string>) {
  for (const path of paths) {
    for (
      let end = path.lastIndexOf('/');
      end > 0;
      end = path.lastIndexOf('/', end - 1)
    ) {
      const parent = path.slice(0, end);

      if (paths.has(parent)) {
        throw new Error(`Output paths conflict: ${parent} and ${path}`);
      }
    }
  }
}

/** 在创建产物时检查当前文件系统上的路径冲突。 */
async function writeFiles<T>(
  directory: string,
  files: ReadonlyMap<string, T>,
  save: (target: string, content: T) => Promise<void>,
) {
  for (const [path, content] of files) {
    const target = outputPath(directory, path);

    try {
      await mkdir(dirname(target), { recursive: true });
      await save(target, content);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;

      if (code === 'EEXIST' || code === 'ENOTDIR') {
        throw new Error(`Output paths conflict on this filesystem: ${path}`, {
          cause: error,
        });
      }
      throw error;
    }
  }
}

/** 先写入同一文件系统下的临时目录，所有文件就绪后再切换。 */
export async function writeOutput(
  outdir: string,
  staticFiles: ReadonlyMap<string, string>,
  files: ReadonlyMap<string, Blob | string>,
) {
  const parent = dirname(outdir);

  await mkdir(parent, { recursive: true });

  await using cleanup = new AsyncDisposableStack();
  const temp = cleanup.use(
    await mkdtempDisposable(join(parent, '.phyllo-build-')),
  );
  const next = join(temp.path, 'next');
  const previous = join(temp.path, 'previous');

  await writeFiles(next, staticFiles, (target, source) =>
    copyFile(source, target, constants.COPYFILE_EXCL),
  );

  await writeFiles(next, files, async (target, content) => {
    await using handle = await open(target, 'wx');

    await write(file(handle.fd), content);
  });

  // 两次重命名之间不让出事件循环，尽量缩短输出目录不可用的时间。
  const current = lstatSync(outdir, { throwIfNoEntry: false });

  if (current && !current.isDirectory()) {
    throw new Error(`Output path is not a directory: ${outdir}`);
  }

  if (current) {
    renameSync(outdir, previous);
  }

  try {
    renameSync(next, outdir);
  } catch (error) {
    if (!current) {
      throw error;
    }

    try {
      renameSync(previous, outdir);
    } catch (restoreError) {
      // 恢复也失败时，保留旧站点并告诉用户它的位置。
      cleanup.move();

      throw new SuppressedError(
        restoreError,
        error,
        `Failed to replace ${outdir} and restore the previous output. Backup preserved at ${previous}.`,
      );
    }
    throw error;
  }
  return [...staticFiles.keys(), ...files.keys()];
}
