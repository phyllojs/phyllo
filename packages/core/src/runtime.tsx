import type { Resources } from 'phyllo';
import { ResourceTags, type SiteApp } from 'phyllo/render';
import { renderToString } from 'react-dom/server';

/**
 * 创建服务端渲染器。
 *
 * @param app - 站点应用。
 * @returns 把页面渲染为完整 HTML 的函数。
 * @throws 页面锚点重复或主题未按约定输出头部资源时抛出错误。
 */
export function createRenderer(app: SiteApp) {
  return async (url: string, resources: Resources) => {
    const tree = await app(url, resources);

    if (!tree) {
      throw new Error(`Cannot render unknown page: ${url}`);
    }
    const output = renderToString(tree);
    const head = { required: false, included: false };
    const anchors = new Set<string>();

    let skipAnchors = false;

    // 片段中误放的 HeadResources 也要报错，避免再次插入资源。
    new HTMLRewriter()
      .on('html, head, script[data-phyllo-resources]', {
        element() {
          head.required = true;
        },
      })
      .on('head > script[data-phyllo-resources][type="application/json"]', {
        element() {
          head.included = true;
        },
      })
      .on('[id], head, template', {
        element(element) {
          if (skipAnchors) {
            return;
          }

          // 头部资源不参与校验，模板内容属于独立的文档片段。
          if (element.tagName === 'head' || element.tagName === 'template') {
            skipAnchors = true;

            element.onEndTag(() => {
              skipAnchors = false;
            });
          }
          const id = element.getAttribute('id');

          if (!id) {
            return;
          }

          if (anchors.has(id)) {
            throw new Error(`Duplicate anchor #${id} in ${url}`);
          }
          anchors.add(id);
        },
      })
      .transform(output);

    if (head.required && !head.included) {
      throw new Error(
        'Themes that render <html> or <head> must render <HeadResources /> inside <head>. Omit it for fragments without <head>.',
      );
    }
    const prefix = head.included
      ? ''
      : renderToString(<ResourceTags resources={resources} url={url} />);

    return '<!doctype html>\n' + prefix + output;
  };
}
/**
 * 生成直接导航到目标地址的跳转页，构建产物直接输出，不经过主题。
 *
 * @param destination - 跳转目标地址。
 * @returns 跳转页的完整 HTML。
 */
export function renderRedirect(destination: string) {
  const page = (
    <html>
      <head>
        <meta charSet="utf-8" />
        <script
          dangerouslySetInnerHTML={{
            __html: `location.replace(${JSON.stringify(destination).replace(/</g, '\\u003c')});`,
          }}
        />
        <meta httpEquiv="refresh" content={`0;url=${destination}`} />
        <link rel="canonical" href={destination} />
        <title>Redirect</title>
      </head>
      <body>
        <noscript>
          <a href={destination}>{destination}</a>
        </noscript>
      </body>
    </html>
  );

  return '<!doctype html>\n' + renderToString(page);
}

/**
 * 生成的服务端入口导出的渲染函数。
 */
export interface RenderRuntime {
  /** 把页面渲染为完整 HTML。 */
  render: ReturnType<typeof createRenderer>;
}
