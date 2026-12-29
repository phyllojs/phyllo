/**
 * 站点级信息，来自 phyllo.config.ts。
 */
export interface SiteData {
  /** 站点部署路径，以 / 开头和结尾，默认为 /。 */
  base: string;
  /** 站点名称。 */
  title?: string;
  /** 站点默认描述。 */
  description?: string;
  /** 主题没有设置 HTML 语言标签时的缺省值，来自 config.lang。 */
  lang?: string;
  /** 是否生成本地搜索索引，来自 config.search。 */
  search?: boolean;
}

/**
 * 页面 frontmatter，字段由主题解释。
 */
export type Frontmatter = Record<string, unknown>;

/**
 * 当前渲染页面的信息。
 */
export interface PageData {
  /** 站内页面地址，不含部署路径。 */
  url: string;
  /** 页面名称。 */
  title: string;
  /** 页面描述，来自 frontmatter。 */
  description?: string;
  /** 源文件路径，主题渲染的虚拟首页没有源文件。 */
  filePath?: string;
  /** 原始 frontmatter。 */
  frontmatter: Frontmatter;
  /** 页面是否包含正文。 */
  hasContent: boolean;
}

/**
 * 内容文件生成的页面。
 *
 * @typeParam Url - 页面地址类型，生成声明后收窄为已知地址。
 */
export interface ContentPage<Url extends string = string> extends PageData {
  url: Url;
  filePath: string;
}
