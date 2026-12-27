import { isNonRootPath } from './routes';

/**
 * 解析跳转映射，展开多级跳转并校验目标页面。
 *
 * @param redirects - 站点配置中的跳转映射。
 * @param pages - 已有的页面地址，用于校验目标页面。
 * @returns 来源地址到最终目标地址的映射。
 * @throws 地址不合法、存在循环跳转或目标页面不存在时抛出错误。
 */
export function resolveRedirects(
  redirects: Record<string, string>,
  pages: ReadonlySet<string>,
): Map<string, string> {
  const targets = new Map(Object.entries(redirects));

  for (const pair of targets) {
    for (const route of pair) {
      if (route !== '/' && !isNonRootPath(route)) {
        throw new Error(
          `Invalid redirect route: ${route}. Use / or an encoded /directory URL without a trailing slash.`,
        );
      }
    }
  }

  for (const [source, target] of targets) {
    const chain = new Set([source]);

    let destination = target;

    for (;;) {
      const next = targets.get(destination);

      if (next === undefined) {
        break;
      }

      if (chain.has(destination)) {
        throw new Error(`Redirect cycle starting at ${source}.`);
      }
      chain.add(destination);
      destination = next;
    }

    if (!pages.has(destination) && destination !== '/') {
      throw new Error(`Redirect destination does not exist: ${destination}`);
    }

    // 沿途的规则直接指向终点，后续规则可复用已展开的结果。
    for (const route of chain) {
      targets.set(route, destination);
    }
  }
  return targets;
}
