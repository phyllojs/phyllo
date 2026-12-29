import { isAbsolute } from 'node:path';

import type { CompileOptions } from '@mdx-js/mdx';
import { type HeadConfig, type HeadTag, type SiteData, withBase } from 'phyllo';
import validate from 'validate-npm-package-name';

import { isNonRootPath } from '../routing/routes';

/** 各标签接受的内联内容字段，空元素没有正文。 */
const HEAD_CONTENT = {
  base: null,
  meta: null,
  link: null,
  style: 'textContent',
  script: 'textContent',
  noscript: 'innerHTML',
} as const satisfies Record<
  keyof HeadConfig,
  'textContent' | 'innerHTML' | null
>;

/** 不能作为普通 HTML 属性传给 React 的字段。 */
const RESERVED_HEAD_PROPS = new Set([
  'textcontent',
  'innerhtml',
  'children',
  'dangerouslysetinnerhtml',
  'key',
  'ref',
  'style',
]);

/** 排除数组、Map 等无法按配置字段读取的值。 */
function isObject(value: unknown): value is Record<string, unknown> {
  return Object.prototype.toString.call(value) === '[object Object]';
}

/**
 * 抛出配置字段类型错误。
 *
 * @param name - 字段名。
 * @param expected - 期望的类型描述。
 * @throws 始终抛出错误。
 */
function invalid(name: string, expected: string): never {
  throw new Error(`${name} must be ${expected}.`);
}

/**
 * 站点配置，来自 phyllo.config.ts。
 */
export interface Config extends Partial<SiteData> {
  /** 主题包名，本地主题也通过工作区包安装。 */
  theme: string;
  /** 按配置顺序追加 head 标签，不与主题输出的标签合并或去重。 */
  head?: HeadConfig;
  /** 页面地址之间的跳转映射。 */
  redirects?: Record<string, string>;
  /** 内容目录，相对于站点根目录。 */
  content?: string;
  /** 构建输出目录，相对于站点根目录。 */
  outdir?: string;
  /** 站内发布前缀到静态文件目录的映射，目录相对于站点根目录。 */
  static?: Record<string, string>;
  markdown?: {
    /** 使用 Shiki 为 Markdown 代码块添加语法高亮，默认开启。 */
    highlight?: boolean;
    remarkPlugins?: NonNullable<CompileOptions['remarkPlugins']>;
    rehypePlugins?: NonNullable<CompileOptions['rehypePlugins']>;
  };
}

/** 校验站点配置文件的默认导出，开发和构建时不会执行 TypeScript 类型检查。 */
function validateConfig(value: unknown): asserts value is Config {
  if (!isObject(value)) {
    throw new Error(
      'phyllo.config.ts must export a configuration object by default.',
    );
  }

  if (
    value.base !== undefined &&
    value.base !== '/' &&
    (!isDirectoryPrefix(value.base) || value.base.startsWith('/_bun/'))
  ) {
    throw new Error(
      'Invalid base. Use / or an encoded /directory/ prefix outside /_bun/ and /_phyllo/.',
    );
  }

  if (value.lang !== undefined) {
    if (typeof value.lang !== 'string') {
      invalid('lang', 'a string');
    }

    try {
      new Intl.Locale(value.lang);
    } catch {
      throw new Error(`Invalid language tag: ${value.lang}.`);
    }
  }

  // 主题是已存在的包，允许 npm 历史包名；新包名的限制只在创建项目时使用。
  if (
    typeof value.theme !== 'string' ||
    !validate(value.theme).validForOldPackages
  ) {
    throw new Error(
      'theme must be a package name. Install local themes as workspace dependencies.',
    );
  }

  if (value.title !== undefined && typeof value.title !== 'string') {
    invalid('title', 'a string');
  }

  if (
    value.description !== undefined &&
    typeof value.description !== 'string'
  ) {
    invalid('description', 'a string');
  }

  if (value.redirects !== undefined && !isObject(value.redirects)) {
    invalid('redirects', 'an object');
  }

  for (const [from, to] of Object.entries(value.redirects ?? {})) {
    if (typeof to !== 'string') {
      invalid(`redirects[${JSON.stringify(from)}]`, 'a string');
    }
  }

  if (value.search !== undefined && typeof value.search !== 'boolean') {
    invalid('search', 'a boolean');
  }

  if (value.content !== undefined && typeof value.content !== 'string') {
    invalid('content', 'a string');
  }

  if (value.outdir !== undefined && typeof value.outdir !== 'string') {
    invalid('outdir', 'a string');
  }

  if (value.static !== undefined && !isObject(value.static)) {
    invalid('static', 'an object');
  }

  for (const [prefix, directory] of Object.entries(value.static ?? {})) {
    if (!isDirectoryPrefix(prefix)) {
      throw new Error(
        `Invalid static prefix: ${prefix}. Use an encoded /directory/ prefix.`,
      );
    }

    if (
      typeof directory !== 'string' ||
      !directory.trim() ||
      directory.includes('\0') ||
      isAbsolute(directory)
    ) {
      invalid(`static[${JSON.stringify(prefix)}]`, 'a relative directory path');
    }
  }

  if (value.markdown !== undefined) {
    if (!isObject(value.markdown)) {
      invalid('markdown', 'an object');
    }

    if (
      value.markdown.highlight !== undefined &&
      typeof value.markdown.highlight !== 'boolean'
    ) {
      invalid('markdown.highlight', 'a boolean');
    }

    for (const name of ['remarkPlugins', 'rehypePlugins']) {
      const plugins = value.markdown[name];

      if (plugins !== undefined && !Array.isArray(plugins)) {
        invalid(`markdown.${name}`, 'an array');
      }
    }
  }
}

/** 目录前缀与页面路径共用编码和保留地址规则。 */
function isDirectoryPrefix(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.endsWith('/') &&
    !value.includes('*') &&
    isNonRootPath(value.slice(0, -1))
  );
}

/** 补齐默认值并把 head 声明转换为渲染所需的标签。 */
export function resolveConfig(value: unknown) {
  validateConfig(value);
  const base = value.base ?? '/';

  return {
    ...value,
    base,
    head: resolveHead(value.head, base),
    redirects: value.redirects ?? {},
    search: value.search ?? false,
    content: value.content ?? 'content',
    outdir: value.outdir ?? 'dist',
    static: value.static ?? {},
    markdown: {
      highlight: value.markdown?.highlight ?? true,
      remarkPlugins: value.markdown?.remarkPlugins ?? [],
      rehypePlugins: value.markdown?.rehypePlugins ?? [],
    },
  };
}

/**
 * 把 head 声明转换成标签数组，保持声明顺序。
 *
 * @remarks
 * 属性名保持 React 的 JSX 写法，渲染端直接交给 React 处理。
 *
 * @param head - head 声明，省略时返回空数组。
 * @param base - 站点部署路径。
 * @returns 按声明顺序排列的标签数组。
 * @throws 标签名、结构、属性值或内联内容不合法时抛出错误。
 */
export function resolveHead(head: unknown, base = '/'): HeadTag[] {
  if (head === undefined) {
    return [];
  }

  if (!isObject(head)) {
    invalid('head', 'an object');
  }
  const tags: HeadTag[] = [];

  for (const [tag, value] of Object.entries(head)) {
    if (value === undefined) {
      continue;
    }

    if (!Object.hasOwn(HEAD_CONTENT, tag)) {
      throw new Error(`Unknown head tag: ${tag}.`);
    }
    const name = tag as HeadTag['tag'];
    const declarations = name === 'base' ? [value] : value;

    if (!Array.isArray(declarations)) {
      throw new Error(`head.${name} must be an array.`);
    }

    for (const declaration of declarations) {
      if (!isObject(declaration)) {
        throw new Error(`head.${name} entries must be objects.`);
      }
      tags.push(resolveHeadTag(name, declaration, base));
    }
  }
  return tags;
}

/** 只把普通属性交给 React，正文单独校验并原样保留。 */
function resolveHeadTag(
  tag: HeadTag['tag'],
  declaration: Record<string, unknown>,
  base: string,
): HeadTag {
  const field = HEAD_CONTENT[tag];
  const result: HeadTag = { tag, attrs: {} };

  for (const [name, value] of Object.entries(declaration)) {
    if (value === undefined) {
      continue;
    }

    if (name === field) {
      if (typeof value !== 'string') {
        invalid(`head.${tag} ${field}`, 'a string');
      }

      if (new RegExp(`</${tag}[\\s/>]`, 'i').test(value)) {
        throw new Error(
          `head.${tag} content cannot contain a closing ${tag} tag.`,
        );
      }
      result.content = value;
      continue;
    }

    const attribute = name.toLowerCase();

    if (
      RESERVED_HEAD_PROPS.has(attribute) ||
      attribute.startsWith('on') ||
      (attribute === 'src' && (tag !== 'script' || name !== 'src')) ||
      (tag === 'script' && attribute === 'data-phyllo-resources')
    ) {
      throw new Error(`head.${tag} does not accept ${name}.`);
    }

    if (
      typeof value !== 'string' &&
      typeof value !== 'number' &&
      typeof value !== 'boolean'
    ) {
      invalid(`Head attribute ${name}`, 'a string, number or boolean');
    }
    result.attrs[name] = value;
  }

  const { attrs, content } = result;

  if (tag === 'script') {
    const external = attrs.src !== undefined;
    const inline = content !== undefined;

    if (external === inline) {
      throw new Error(
        'head.script entries must specify either src or textContent.',
      );
    }
  } else if (field && content === undefined) {
    throw new Error(`head.${tag} entries must include a string ${field}.`);
  }

  if (tag === 'link' || attrs.src !== undefined) {
    const key = tag === 'link' ? 'href' : 'src';
    const url = attrs[key];

    if (typeof url !== 'string' || !url.trim()) {
      invalid(`head.${tag} ${key}`, 'a non-empty string');
    }
    attrs[key] = withBase(base, url);
  }
  return result;
}
