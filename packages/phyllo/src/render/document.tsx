import { createElement, type PropsWithChildren } from 'react';

import { useRenderContext } from '../context';
import type { HeadTag, Resources } from '../head';

/** 供主题在 head 中输出当前页的资源。 */
export function HeadResources({ children }: PropsWithChildren) {
  const { page, resources } = useRenderContext();

  return (
    <ResourceTags resources={resources} url={page.url}>
      {children}
    </ResourceTags>
  );
}

/** 主题未输出 head 时，服务端也可以独立渲染相同的资源标签。 */
export function ResourceTags({
  resources,
  url,
  children,
}: PropsWithChildren<{ resources: Resources; url: string }>) {
  const { head, styles, scripts } = resources;
  const json = JSON.stringify({ ...resources, url }).replace(/</g, '\\u003c');

  return (
    <>
      {head?.filter(isHeadPrelude).map(renderHeadTag)}
      {children}
      {styles.map(href => (
        <link key={href} rel="stylesheet" href={href} />
      ))}
      {head?.filter(tag => !isHeadPrelude(tag)).map(renderHeadTag)}
      <script
        data-phyllo-resources=""
        type="application/json"
        dangerouslySetInnerHTML={{ __html: json }}
      />
      {scripts.map(src => (
        <script key={src} type="module" src={src} />
      ))}
    </>
  );
}

/**
 * 判断标签是否为需要优先输出的 head prelude。
 *
 * @param tag - head 标签。
 * @returns 标签需要在主题内容之前输出时为 `true`。
 */
function isHeadPrelude({ tag, attrs }: HeadTag) {
  return tag === 'base' || (tag === 'meta' && attrs.charSet !== undefined);
}

/** 内联内容原样输出，避免 React 对字符串子节点再次转义。 */
function renderHeadTag({ tag, attrs, innerHTML, textContent }: HeadTag, key: number) {
  const content = innerHTML ?? textContent;

  return createElement(tag, {
    ...attrs,
    key,
    dangerouslySetInnerHTML:
      content === undefined ? undefined : { __html: content },
  });
}
