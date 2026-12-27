import { createRequire } from 'node:module';
import { isAbsolute, resolve } from 'node:path';

import {
  build,
  type BuildArtifact,
  type BuildConfig,
  type ModuleGraph,
} from 'bun';

/** Bun 的模块标识可以带查询参数，文件监听和输出目录校验只使用路径。 */
export function modulePath(id: string) {
  return id.replace(/\?.*$/, '');
}

/** 只收集文件模块，排除内置模块和带命名空间的虚拟模块。 */
function moduleFiles(modules: object) {
  return Object.keys(modules).filter(isAbsolute).map(modulePath);
}

/** 在配置图内创建 require，避免读取宿主进程的模块缓存。 */
export function configInputs(graph: ModuleGraph) {
  return moduleFiles(graph.run(createRequire, import.meta.path).cache);
}

/** 打包单个入口，返回入口关联的样式和实际参与构建的文件。 */
export async function bundle(options: BuildConfig) {
  const { outputs, metafile } = await build({
    jsx: { runtime: 'automatic', importSource: 'react' },
    ...options,
    metafile: true,
    absPaths: ['metafile'],
  });

  const entry = outputs.find(output => output.kind === 'entry-point');
  const metadata = entry && metafile?.outputs[resolve(entry.path)];

  if (!metafile || !entry || !metadata) {
    throw new Error('Bun did not return entry point metadata.');
  }
  const inputs = moduleFiles(metafile.inputs);

  return { entry, cssBundle: metadata.cssBundle, outputs, inputs };
}

/** 从本次打包结果加载入口模块，避免复用旧的模块缓存。 */
export async function importBundle<T>(entry: BuildArtifact): Promise<T> {
  const url = URL.createObjectURL(entry);

  try {
    return (await import(url)) as T;
  } finally {
    URL.revokeObjectURL(url);
    // 撤销 Blob 地址不会移除 Bun 缓存的模块。
    delete require.cache[url];
  }
}
