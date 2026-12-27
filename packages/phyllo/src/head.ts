import type { JSX } from 'react';

/** 显式排除不适用的正文字段，避免通过变量传入时绕过多余属性检查。 */
type HeadEntry<Tag extends keyof JSX.IntrinsicElements, Fields = unknown> = {
  [Key in keyof JSX.IntrinsicElements[Tag]]: Key extends
    'children' | 'key' | 'ref' | 'dangerouslySetInnerHTML' | `on${string}`
    ? never
    : Extract<
        JSX.IntrinsicElements[Tag][Key],
        string | number | boolean | undefined
      >;
} & Fields & {
    [Key in Exclude<'textContent' | 'innerHTML', keyof Fields>]?: never;
  };

type ScriptSource =
  { src: string; textContent?: never } | { src?: never; textContent: string };

/**
 * 站点配置中的 head 声明。
 */
export interface HeadConfig {
  /** 单个 base 标签。 */
  base?: HeadEntry<'base'>;
  /** meta 标签数组。 */
  meta?: HeadEntry<'meta'>[];
  /** link 标签数组，每项必须提供 href。 */
  link?: HeadEntry<'link', { href: string }>[];
  /** style 标签数组，每项通过 textContent 提供 CSS。 */
  style?: HeadEntry<'style', { textContent: string }>[];
  /** 每个脚本只能指定外部地址或内联代码。 */
  script?: HeadEntry<'script', ScriptSource>[];
  /** noscript 标签数组，通过 innerHTML 提供内容。 */
  noscript?: HeadEntry<'noscript', { innerHTML: string }>[];
}

/**
 * 归一化后的 head 标签。
 */
export interface HeadTag {
  /** 标签名。 */
  tag: keyof HeadConfig;
  /** 标签属性，使用 React 的属性名。 */
  attrs: Record<string, string | number | boolean>;
  /** 已校验的内联脚本、样式或 noscript 内容。 */
  content?: string;
}

/**
 * 页面头部资源，由 core 注入到渲染上下文。
 */
export interface Resources {
  /** 主题样式表路径。 */
  styles: string[];
  /** 主题脚本路径。 */
  scripts: string[];
  /** 站点配置追加的 head 标签。 */
  head?: HeadTag[];
}
