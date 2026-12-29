import { hydrateRoot, type Root } from 'react-dom/client';

import type { Resources } from '../head';
import type { SiteApp } from './app';

// 首次接管前为 undefined，整页刷新开始后为 null，不再接收旧文档的更新。
const state: { root?: Root | null } = import.meta.hot.data;

// Bun 决定整页刷新后仍会执行本轮热更新，先卸载旧根及其订阅。
import.meta.hot.on('bun:beforeFullReload', () => {
  state.root?.unmount();
  state.root = null;
});

/**
 * 启动客户端：加载当前页面的内容模块并接管服务端输出。
 *
 * @param app - 站点应用。
 */
export async function startClient(app: SiteApp) {
  if (state.root === null) {
    return;
  }
  const initial = JSON.parse(
    document.querySelector('script[data-phyllo-resources]')!.textContent!,
  ) as Resources & { path: string };
  const tree = await app(initial.path, initial);

  if (!tree) {
    if (!import.meta.hot) {
      throw new Error(`Cannot hydrate unknown page: ${initial.path}`);
    }

    // 等索引确认当前页面已删除，再请求新的响应。
    if (tree === undefined) {
      location.reload();
    }
    return;
  }

  if (state.root === undefined) {
    state.root = hydrateRoot(document, tree);
  } else {
    state.root?.render(tree);
  }
}
