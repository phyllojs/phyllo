import { createContext, useContext } from 'react';

import type { ContentPage, PageData, SiteData } from './data';
import type { Resources } from './head';

/** 构建生成的应用上下文，供服务端和浏览器共用。 */
export interface AppContext {
  /** 站点公共配置。 */
  site: SiteData;
  /** 全部内容页面。 */
  pages: readonly ContentPage[];
  /** 没有首页源文件和根路径重定向时的虚拟首页。 */
  home?: PageData;
  /** 本地搜索索引的地址。 */
  searchUrl?: string;
}

/** 主题与正文共享的当前页面渲染上下文。 */
interface RenderContextValue extends Pick<
  AppContext,
  'site' | 'pages' | 'searchUrl'
> {
  page: PageData;
  resources: Resources;
}

export const RenderContext = createContext<RenderContextValue | null>(null);

export function useRenderContext() {
  const context = useContext(RenderContext);

  if (!context) {
    throw new Error(
      'Phyllo components and hooks must be used inside a Phyllo page.',
    );
  }
  return context;
}
