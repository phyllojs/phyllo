import { type BunPlugin, type PluginBuilder } from 'bun';

import { type ContentLoader, logicalContentFile } from '../content';
import { loadContent } from '../content/compile';
import { ASSET_MODULE, assetModule, loadDevCss, resolveAsset } from './assets';

/** 区分图片的 JS 包装模块和 CSS 引用的原文件。 */
const ASSET_NAMESPACE = 'phyllo-asset';

/** 主题、正文和渲染入口共用站点的运行时，条件导出由 Bun 按构建目标选择。 */
export function resolveSiteRuntime(builder: PluginBuilder, root: string) {
  builder.onResolve(
    { filter: /^(?:phyllo|react|react-dom)(?:\/|$)/ },
    ({ path, kind, resolveDir }) => {
      // builder.resolve 会再次经过 onResolve，到达站点根目录后交给原生解析。
      if (resolveDir !== root) {
        return builder.resolve(path, { kind, resolveDir: root });
      }
    },
  );
}

/**
 * 创建 Bun 构建插件：解析运行时依赖，并用内容编译结果加载 MDX。
 *
 * @param options - 插件选项。
 * @returns Bun 构建插件。
 */
export function contentPlugin(options: ContentLoader): BunPlugin {
  const { project, devInputs } = options;
  // 两端共享本轮图片读取结果，确保同一源文件只产生一个地址。
  const assets = new Map<string, Promise<string>>();

  return {
    name: 'phyllo',
    setup(build) {
      resolveSiteRuntime(build, project.root);

      // 内容模块按真实位置解析；加载时按真实目录映射还原逻辑路径编译。
      build.onLoad({ filter: /\.mdx?$/ }, async ({ path }) => {
        const filename = logicalContentFile(path, options.directories);
        const { code } = await loadContent(filename, options.compile, options.files);

        devInputs?.content.set(filename, code);
        return { contents: code, loader: 'jsx' };
      });

      if (devInputs) {
        build.onLoad({ filter: /\.css$/ }, args => loadDevCss(args, options));
      }

      build.onResolve({ filter: ASSET_MODULE }, args => {
        const path = resolveAsset(args);

        if (path) {
          return { path, namespace: ASSET_NAMESPACE };
        }
      });

      build.onLoad(
        { filter: /.*/, namespace: ASSET_NAMESPACE },
        async ({ path }) => {
          devInputs?.files.add(path);

          const contents = await assets.getOrInsertComputed(path, source =>
            assetModule(source, options),
          );

          return { contents, loader: 'js' };
        },
      );
    },
  };
}
