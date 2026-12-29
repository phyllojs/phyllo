import { realpath } from 'node:fs/promises';

import {
  file,
  type OnLoadArgs,
  type OnLoadResult,
  type OnResolveArgs,
  resolveSync,
} from 'bun';

import { assertInputOutsideOutdir } from '../config/project';
import type { ContentLoader } from '../content';
import { mediaPath } from '../utils/path';

type AssetLoader = Pick<ContentLoader, 'project' | 'files'>;

/** 通过模块导入的静态资源扩展名。 */
export const ASSET_MODULE = /\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i;

/** 只接管 JavaScript 导入，CSS 的 url() 和 @import 交给 Bun 处理。 */
export function resolveAsset({ kind, path, resolveDir }: OnResolveArgs) {
  if (
    kind !== 'import-statement' &&
    kind !== 'dynamic-import' &&
    kind !== 'require-call'
  ) {
    return;
  }

  try {
    return resolveSync(path, resolveDir);
  } catch (error) {
    // 缺失的导入由 Bun 定位到源文件，开发时补回文件后可以重新解析。
    if (
      error instanceof ResolveMessage &&
      error.code === 'ERR_MODULE_NOT_FOUND'
    ) {
      return;
    }
    throw error;
  }
}

/**
 * 把静态资源写入构建产物，生成导出 URL 的模块代码。
 *
 * 服务端、构建端与开发端的客户端共用同一套内容哈希地址，避免路径不一致。
 *
 * @param path - 资源文件的绝对路径。
 * @param loader - 当前构建的资源加载环境。
 * @param baseModule - 开发客户端从热更新模块读取当前部署路径。
 * @returns 模块代码。
 * @throws 资源位于输出目录内时抛出错误。
 */
export async function assetModule(
  path: string,
  { project, files }: AssetLoader,
  baseModule?: string,
): Promise<string> {
  assertInputOutsideOutdir(project.outdir, await realpath(path));

  const asset = file(path);
  const bytes = await asset.arrayBuffer();
  const target = mediaPath(path, bytes);

  files.set(target, new Blob([bytes], { type: asset.type }));

  // Bun 会缓存地址模块，开发客户端通过共享入口跟随部署路径变化。
  if (baseModule) {
    return [
      `import { base } from ${JSON.stringify(baseModule)};`,
      `export default base + ${JSON.stringify(target)};`,
    ].join('\n');
  }
  return `export default ${JSON.stringify(project.config.base + target)};`;
}

/** 开发时保留显式导入的值，普通样式仍由 Bun 热更新。 */
export async function loadDevCss(
  { path, with: attrs }: OnLoadArgs,
  loader: AssetLoader,
  baseModule?: string,
): Promise<OnLoadResult> {
  // Bun 1.5 热更新时会按扩展名重新加载文本，导致组件丢失导入值。
  if (attrs?.type === 'text') {
    return { loader: 'text', contents: await file(path).text() };
  }

  // Bun.serve 和 Bun.build 的文件地址不同，接管时两端需要同一个 URL。
  if (attrs?.type === 'file') {
    return {
      loader: 'js',
      contents: await assetModule(path, loader, baseModule),
    };
  }
}
