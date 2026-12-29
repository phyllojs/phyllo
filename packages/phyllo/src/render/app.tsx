import type { ComponentType, PropsWithChildren } from 'react';

import { type AppContext, RenderContext } from '../context';
import type { Resources } from '../head';
import { withBase } from '../url';

/**
 * 创建站点应用的输入。
 */
interface AppOptions extends AppContext {
  /** 主题布局组件。 */
  Layout: ComponentType<PropsWithChildren>;
  /** 内容文件相对路径到组件加载函数的映射。 */
  loaders: Record<string, () => Promise<ComponentType>>;
}

/**
 * 创建站点应用：按地址查找页面并创建主题节点。
 *
 * @param options - 站点应用的输入。
 * @returns 加载正文并创建页面渲染树的函数。
 */
export function createApp(options: AppOptions) {
  const { Layout, site, pages, home, loaders, searchUrl } = options;

  return async (url: string, resources: Resources) => {
    // 部署路径变更时由热更新入口导航，避免将旧地址误判为已删除的页面。
    if (import.meta.hot && location.pathname !== withBase(site.base, url)) {
      return null;
    }
    const page =
      pages.find(page => page.url === url) ?? (url === '/' ? home : undefined);

    if (!page) {
      return;
    }
    const load = page.filePath ? loaders[`./${page.filePath}`] : undefined;

    if (page.filePath && !load) {
      // 删除文件时，Bun 可能先移除 glob 匹配，页面索引稍后才更新。
      if (import.meta.hot) {
        return null;
      }
      throw new Error(`Missing content module: ${page.filePath}`);
    }
    const Content = await load?.();

    return (
      <RenderContext value={{ site, pages, page, resources, searchUrl }}>
        <Layout>{Content && <Content />}</Layout>
      </RenderContext>
    );
  };
}

/**
 * 站点应用的类型。
 */
export type SiteApp = ReturnType<typeof createApp>;
