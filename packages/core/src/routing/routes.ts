/**
 * 页面 URL 与输出文件的对应关系。
 */
export interface RouteTable {
  /** 页面 URL 到输出文件名的映射。 */
  routes: ReadonlyMap<string, string>;
  /** 带尾斜杠的地址和输出文件地址，均指向规范 URL。 */
  aliases: ReadonlyMap<string, string>;
}

/**
 * 将相对文件路径转换为站内地址，保留目录分隔符。
 *
 * @param path - 使用 `/` 分隔的相对路径。
 * @returns 按路径段编码的站内地址。
 */
export function fileUrl(path: string): string {
  return `/${path.split('/').map(encodeURIComponent).join('/')}`;
}

/** 判断站内地址是否占用框架的资源路径。 */
export function isReservedUrl(url: string): boolean {
  return url === '/_phyllo' || url.startsWith('/_phyllo/');
}

/** 校验非根路径，重定向和静态目录各自处理根路径与尾斜杠。 */
export function isNonRootPath(path: string): boolean {
  if (!path.startsWith('/') || isReservedUrl(path)) {
    return false;
  }

  try {
    const decoded = decodeURIComponent(path.slice(1));

    return (
      !decoded.includes('\\') &&
      [...decoded].every(character => character.charCodeAt(0) >= 32) &&
      decoded
        .split('/')
        .every(part => part !== '' && part !== '.' && part !== '..') &&
      fileUrl(decoded) === path
    );
  } catch {
    return false;
  }
}

/**
 * 为页面和重定向生成路由表及别名。
 *
 * @param pages - 页面地址列表。
 * @param redirects - 需要生成跳转页的页面地址。
 * @returns 路由表与别名表。
 * @throws 输出文件地址被其他路由或其输出文件占用时抛出错误。
 */
export function resolveRoutes(
  pages: Iterable<string>,
  redirects: Iterable<string>,
): RouteTable {
  const urls = new Set(['/', ...pages, ...redirects]);
  const routes = new Map<string, string>();
  const aliases = new Map<string, string>();

  for (const url of urls) {
    const filename =
      url === '/' ? 'index.html' : `${decodeURIComponent(url).slice(1)}.html`;
    const outputUrl = fileUrl(filename);
    const owner = aliases.get(outputUrl);

    if (urls.has(outputUrl)) {
      throw new Error(
        `Route ${url} generates ${outputUrl}, which is also a route.`,
      );
    }

    if (owner !== undefined) {
      throw new Error(
        `Routes ${owner} and ${url} both generate ${filename}. Rename one of the content pages or redirects.`,
      );
    }
    routes.set(url, filename);
    aliases.set(outputUrl, url);

    if (url !== '/') {
      aliases.set(`${url}/`, url);
    }
  }
  return { routes, aliases };
}
