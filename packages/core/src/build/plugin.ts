import { type BunPlugin, type PluginBuilder, resolveSync } from 'bun';

import type { Project } from '../config/project';
import { logicalContentFile } from '../content';
import { type createCompiler, loadContent } from '../content/compile';

import { ASSET_MODULE, ASSET_NAMESPACE, assetModule } from './assets';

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
 * 内容构建插件选项。
 */
export interface ContentPluginOptions {
  /** 解析后的站点工程信息。 */
  project: Project;
  /** 内容编译器。 */
  compile: ReturnType<typeof createCompiler>;
  /** 收集构建产物的映射。 */
  files: Map<string, Blob | string>;
  /** 真实目录到内容逻辑目录的映射，省略时内容模块按真实路径编译。 */
  directories?: ReadonlyMap<string, string>;
  /** 服务端打包时把样式表替换为空模块。 */
  server?: boolean;
}

/**
 * 创建 Bun 构建插件：解析运行时依赖，并用内容编译结果加载 MDX。
 *
 * @param options - 插件选项。
 * @returns Bun 构建插件。
 */
export function contentPlugin(options: ContentPluginOptions): BunPlugin {
  const {
    project,
    compile,
    files,
    directories = new Map<string, string>(),
    server = false,
  } = options;

  return {
    name: 'phyllo',
    setup(build) {
      resolveSiteRuntime(build, project.root);

      // 内容模块按真实位置解析；加载时按真实目录映射还原逻辑路径编译。
      build.onLoad({ filter: /\.mdx?$/ }, async ({ path }) => ({
        contents: (
          await loadContent(
            logicalContentFile(path, directories),
            compile,
            files,
          )
        ).code,
        loader: 'jsx',
      }));

      // 主题从 JS 导入的图片统一走内容哈希地址，CSS 的 url() 保持 Bun 的处理。
      build.onResolve({ filter: ASSET_MODULE }, args => {
        if (
          args.kind !== 'import-statement' &&
          args.kind !== 'dynamic-import' &&
          args.kind !== 'require-call'
        ) {
          return;
        }
        // 包装模块使用独立虚拟路径，避免与 CSS 引用的同一文件共用模块身份。
        return {
          path: `${resolveSync(args.path, args.resolveDir)}?phyllo-asset`,
          namespace: ASSET_NAMESPACE,
        };
      });

      build.onLoad(
        { filter: /.*/, namespace: ASSET_NAMESPACE },
        async ({ path }) => ({
          contents: await assetModule(
            project,
            path.replace(/\?phyllo-asset$/, ''),
            files,
          ),
          loader: 'js',
        }),
      );

      if (server) {
        build.onLoad({ filter: /\.css$/ }, () => ({
          contents: 'export default {};',
          loader: 'js',
        }));
      }
    },
  };
}
