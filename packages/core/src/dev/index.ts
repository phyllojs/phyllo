import { join } from 'node:path';

import { spawn, write } from 'bun';

import { resolveProjectPaths } from '../config/project';

/**
 * 开发服务器选项。
 */
export interface DevOptions {
  /** 监听端口，默认为 3000。 */
  port?: number;
  /** 监听地址，默认为 localhost。 */
  hostname?: string;
}

/**
 * 启动开发服务器进程。
 *
 * @param directory - 站点根目录，默认为当前目录。
 * @param options - 开发服务器选项。
 * @returns 开发服务器的地址、退出状态与停止方法。
 * @throws 站点缺少配置文件时抛出错误。
 */
export async function dev(directory = '.', options: DevOptions = {}) {
  const { root, workDir } = await resolveProjectPaths(directory);
  const bunfig = join(workDir, 'bunfig.toml');
  const serverEntry = join(import.meta.dir, 'server.ts');

  // Bun 的 HTML 打包流程从 [serve.static] 加载插件，子进程使用独立配置。
  await write(
    bunfig,
    ['[serve.static]', `plugins = [${JSON.stringify(serverEntry)}]`, ''].join(
      '\n',
    ),
  );

  const ready = Promise.withResolvers<URL>();
  const child = spawn(
    [
      process.execPath,
      `--config=${bunfig}`,
      serverEntry,
      JSON.stringify(options),
    ],
    {
      cwd: root,
      stdout: 'inherit',
      stderr: 'inherit',
      onExit(_, code, signal, error) {
        // 只在收到就绪消息前退出时，启动才会失败。
        ready.reject(
          error ?? new Error(`Development server exited (${signal ?? code}).`),
        );
      },
      ipc(message) {
        if (typeof message === 'string') {
          ready.resolve(new URL(message));
        }
      },
    },
  );

  return {
    url: await ready.promise,
    exited: child.exited,
    async stop() {
      child.kill('SIGTERM');
      await child.exited;
    },
  };
}
