/** 为站内绝对路径加上部署前缀，保留外部网址、相对路径、查询参数和锚点。 */
export function withBase(base: string, url: string): string {
  return base !== '/' && url.startsWith('/') && !url.startsWith('//')
    ? base + url.slice(1)
    : url;
}
