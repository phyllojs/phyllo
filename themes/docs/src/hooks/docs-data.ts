import {
  type ContentPage,
  type Frontmatter,
  type PageData,
  type SiteData,
  withBase,
} from 'phyllo';

import { LINK_ICON_LABELS, type LinkIcon } from '../components/icon';
import type { AlgoliaOptions } from './algolia';

/**
 * 页面布局：首页、文档、普通页面，或 false 表示不输出布局外壳。
 */
type DocsLayout = 'home' | 'doc' | 'page' | false;

/**
 * 侧边栏分组。
 */
export interface SidebarGroup {
  label: string;
  items: SidebarItem[];
  href?: never;
}

/**
 * 侧边栏文章链接。
 */
export interface SidebarLink {
  href: string;
  label?: string;
  items?: never;
}

/**
 * 侧边栏条目：分组或文章链接。
 */
export type SidebarItem = SidebarGroup | SidebarLink;

/**
 * 解析后的侧边栏文章。
 */
interface SidebarArticle {
  path: string;
  href: string;
  label: string;
  groups: string[];
}

/**
 * 解析后的侧边栏分组。
 */
interface ResolvedSidebarGroup {
  label: string;
  items: SidebarEntry[];
}

/**
 * 解析后的侧边栏条目：嵌套分组或文章链接。
 */
export type SidebarEntry = ResolvedSidebarGroup | SidebarArticle;

/**
 * 顶部导航分区，带侧边栏。
 */
export interface NavSection {
  label: string;
  sidebar: SidebarGroup[];
  href?: never;
  items?: never;
}

/**
 * 顶部导航链接。
 */
export interface NavLink {
  label: string;
  href: string;
  sidebar?: never;
  items?: never;
}

/**
 * 顶部导航条目：分区、链接或下拉。
 */
export type NavItem =
  | NavSection
  | NavLink
  | {
      label: string;
      items: (NavSection | NavLink)[];
      sidebar?: never;
      href?: never;
    };

/**
 * 站点数据与首页 frontmatter 中声明的展示配置。
 */
export interface DocsSite extends SiteData {
  logo?: string;
  links?: { icon: LinkIcon; href: string }[];
  nav?: NavItem[];
}

/**
 * 语言范围：语言标签与界面显示名。
 */
export interface DocsLocale {
  lang: string;
  label: string;
}

/**
 * 搜索配置：本地索引或 Algolia。
 */
export type DocsSearch =
  { provider: 'local' } | { provider: 'algolia'; options: AlgoliaOptions };

/**
 * 首页 Hero 配置。
 */
export interface HeroOptions {
  title?: string;
  description?: string;
  image?: { src: string; alt: string };
  actions?: { label: string; href: string }[];
}

/**
 * 文档主题的首页 frontmatter。
 */
export interface DocsFrontmatter
  extends Pick<DocsSite, 'logo' | 'links' | 'nav'>, Frontmatter {
  /** 首页标题，省略时使用站点标题。 */
  title?: string;
  /** 根首页中的语言范围映射，键使用 /zh/ 形式。 */
  locales?: Record<string, DocsLocale>;
  /** 根首页中的搜索配置。省略时跟随站点的本地索引开关。 */
  search?: DocsSearch | false;
  layout?: DocsLayout;
  hero?: HeroOptions;
  features?: { title: string; description: string }[];
}

/**
 * 解析文档主题数据所需的输入。
 */
interface DocsInput {
  /** 站点级信息。 */
  site: SiteData;
  /** 当前页面。 */
  page: PageData;
  /** 全部内容页面。 */
  pages: readonly ContentPage[];
}

/**
 * 主题内置的界面文案，按语言代码索引。
 */
const UI_TEXT = {
  en: {
    docs: 'Documentation',
    home: 'Overview',
    search: 'Search documentation…',
    searchButton: 'Search',
    close: 'Close search',
    empty: 'No matching pages.',
    searchHint: 'Enter a search term.',
    searchLoading: 'Searching…',
    searchFailed: 'Search is unavailable. Please try again.',
    retry: 'Retry',
    start: 'Get started',
    navigation: 'Main navigation',
    breadcrumb: 'Breadcrumb',
    pagination: 'Article navigation',
    contents: 'On this page',
    anchor: 'Link to section',
    previous: 'Previous',
    next: 'Next',
    menu: 'Documentation menu',
    skip: 'Skip to content',
    language: 'Language',
    dark: 'Switch to dark mode',
    light: 'Switch to light mode',
    callout: {
      note: 'Note',
      tip: 'Tip',
      info: 'Info',
      warning: 'Warning',
      danger: 'Danger',
    },
  },
  zh: {
    docs: '文档',
    home: '概览',
    search: '搜索文档……',
    searchButton: '搜索',
    close: '关闭搜索',
    empty: '没有找到相关页面。',
    searchHint: '输入关键词，查找相关内容。',
    searchLoading: '正在搜索……',
    searchFailed: '搜索暂时不可用，请重试。',
    retry: '重试',
    start: '开始使用',
    navigation: '主导航',
    breadcrumb: '面包屑导航',
    pagination: '上下篇导航',
    contents: '本页内容',
    anchor: '链接到章节',
    previous: '上一篇',
    next: '下一篇',
    menu: '文档目录',
    skip: '跳到正文',
    language: '语言',
    dark: '切换到暗色模式',
    light: '切换到亮色模式',
    callout: {
      note: '说明',
      tip: '提示',
      info: '信息',
      warning: '警告',
      danger: '危险',
    },
  },
};

function within(path: string, prefix: string) {
  return path === prefix || path.startsWith(`${prefix}/`);
}

function hasLabel(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** 语言标签的排序规则。 */
const LANGUAGE_ORDER = new Intl.Collator('en');

function resolveHref(base: string, href: string) {
  // 导航与图标链接只校验地址形式，重定向与公共文件不在内容页面集合中。
  if (!/^(?:[/#]|[a-z][a-z\d+.-]*:)/i.test(href)) {
    throw new Error(`Link must be an absolute path or URL: ${href}`);
  }
  return withBase(base, href);
}

/** 为一份导航建立侧栏和文章位置索引。 */
function resolveNavigation(
  articlesByPath: ReadonlyMap<string, ContentPage>,
  base: string,
  items: NavItem[] = [],
) {
  if (!Array.isArray(items)) {
    throw new Error('nav must be an array of sections, links or dropdowns.');
  }
  const resolveEntry = (entry: NavSection | NavLink) => {
    if (!entry || !hasLabel(entry.label) || 'items' in entry) {
      throw new Error('Nav entries require label and either href or sidebar.');
    }

    if ('href' in entry) {
      if (!hasLabel(entry.href) || 'sidebar' in entry) {
        throw new Error('Nav links require href without sidebar.');
      }
      return { label: entry.label, href: resolveHref(base, entry.href) };
    }

    if (!Array.isArray(entry.sidebar) || !entry.sidebar.length) {
      throw new Error('Nav sections require label and a non-empty sidebar.');
    }
    const pages: SidebarArticle[] = [];
    const resolveGroup = (
      group: SidebarGroup,
      parents: string[] = [],
    ): ResolvedSidebarGroup => {
      if (
        !group ||
        typeof group !== 'object' ||
        !hasLabel(group.label) ||
        !Array.isArray(group.items) ||
        !group.items.length ||
        'href' in group
      ) {
        throw new Error('Sidebar groups require label and non-empty items.');
      }
      const groups = [...parents, group.label];

      return {
        label: group.label,
        items: group.items.map(entry => {
          if (!entry || typeof entry !== 'object') {
            throw new Error('Sidebar items must be links or groups.');
          }

          if ('items' in entry) {
            return resolveGroup(entry as SidebarGroup, groups);
          }

          if (
            typeof entry.href !== 'string' ||
            (entry.label !== undefined && !hasLabel(entry.label))
          ) {
            throw new Error(
              'Sidebar items require href and an optional label.',
            );
          }
          const article = articlesByPath.get(entry.href);

          if (!article) {
            throw new Error(`Sidebar article not found: ${entry.href}`);
          }
          const link = {
            path: article.path,
            href: article.url,
            label: entry.label ?? article.title,
            groups,
          };

          pages.push(link);

          return link;
        }),
      };
    };
    const sidebar = entry.sidebar.map(group => resolveGroup(group));
    const [firstPage] = pages;

    return { label: entry.label, href: firstPage!.href, sidebar, pages };
  };
  const nav = items.map(entry => {
    if (entry?.items === undefined) {
      return resolveEntry(entry);
    }

    if (
      !hasLabel(entry.label) ||
      !Array.isArray(entry.items) ||
      !entry.items.length ||
      'sidebar' in entry ||
      'href' in entry
    ) {
      throw new Error(
        'Nav dropdowns require label and non-empty items of links or sections.',
      );
    }
    return { label: entry.label, items: entry.items.map(resolveEntry) };
  });
  const entries = nav.flatMap(entry =>
    'items' in entry ? entry.items : [entry],
  );
  const owners = new Map<
    string,
    {
      chapter: (typeof entries)[number];
      groups: string[];
      previous?: SidebarArticle;
      next?: SidebarArticle;
    }
  >();

  for (const chapter of entries) {
    chapter.pages?.forEach((article, index, pages) => {
      if (owners.has(article.path)) {
        throw new Error(`Duplicate navigation article: ${article.path}`);
      }
      owners.set(article.path, {
        chapter,
        groups: article.groups,
        previous: pages[index - 1],
        next: pages[index + 1],
      });
    });
  }
  const [first] = owners.values();

  return { nav, entries, owners, firstPage: first?.chapter.href };
}

/** 同一批页面共用索引，热更新替换页面列表后自动使用新索引。 */
const pageIndexes = new WeakMap<
  readonly ContentPage[],
  ReturnType<typeof indexDocs>
>();

function indexDocs(pages: readonly ContentPage[], base: string) {
  const articlesByPath = new Map(pages.map(page => [page.path, page]));
  const shared = (articlesByPath.get('/')?.frontmatter ??
    {}) as DocsFrontmatter;

  if (
    shared.locales !== undefined &&
    (!shared.locales ||
      typeof shared.locales !== 'object' ||
      Array.isArray(shared.locales))
  ) {
    throw new Error(
      'locales must map URL prefixes to lang and label in content/index.mdx.',
    );
  }
  const seen = new Set<string>();
  const locales = Object.entries(shared.locales ?? {}).map(
    ([prefix, value]) => {
      if (
        !/^\/(?:[^/?#]+\/)+$/.test(prefix) ||
        prefix
          .split('/')
          .slice(1, -1)
          .some(segment => {
            try {
              const decoded = decodeURIComponent(segment);

              return (
                decoded === '.' ||
                decoded === '..' ||
                /[/\\]/.test(decoded) ||
                [...decoded].some(character => character.charCodeAt(0) < 32) ||
                encodeURIComponent(decoded) !== segment
              );
            } catch {
              return true;
            }
          })
      ) {
        throw new Error(
          `Invalid locale prefix: ${prefix}. Use an encoded /directory/ prefix.`,
        );
      }

      if (!value || !hasLabel(value.lang) || !hasLabel(value.label)) {
        throw new Error(`Locale ${prefix} requires lang and label.`);
      }
      const lang = new Intl.Locale(value.lang).toString();

      if (seen.has(lang)) {
        throw new Error(`Duplicate locale language: ${lang}.`);
      }
      seen.add(lang);

      const path = prefix.slice(0, -1);
      const home = articlesByPath.get(path);

      if (home && !/\/index\.mdx?$/.test(home.filePath)) {
        const file = home.filePath.replace(/(\.mdx?)$/, '/index$1');

        throw new Error(
          `Locale ${prefix} conflicts with ${home.filePath}. Use ${file} for the locale home page.`,
        );
      }

      return { lang, label: value.label, path, home };
    },
  );

  for (const locale of locales) {
    const parent = locales.find(
      candidate => candidate !== locale && within(locale.path, candidate.path),
    );

    if (parent) {
      throw new Error(
        `Locale ranges cannot overlap: ${parent.path}/ and ${locale.path}/.`,
      );
    }
  }
  locales.sort(
    (a, b) =>
      LANGUAGE_ORDER.compare(a.label, b.label) ||
      LANGUAGE_ORDER.compare(a.lang, b.lang),
  );

  if (shared.logo !== undefined && !hasLabel(shared.logo)) {
    throw new Error('logo must be an image URL.');
  }

  if (shared.links !== undefined && !Array.isArray(shared.links)) {
    throw new Error('links must be an array of links with icon and href.');
  }
  const links = shared.links?.map(link => {
    if (
      !link ||
      !hasLabel(link.icon) ||
      !hasLabel(link.href) ||
      'label' in link
    ) {
      throw new Error('Site links require icon and href, without label.');
    }

    if (!Object.hasOwn(LINK_ICON_LABELS, link.icon)) {
      throw new Error(`Unsupported link icon: ${link.icon}`);
    }
    return { icon: link.icon, href: resolveHref(base, link.href) };
  });

  // 继承同一份导航的语言共用侧栏，浏览器只解析当前页面用到的导航。
  const navigation = new Map<
    NavItem[] | undefined,
    ReturnType<typeof resolveNavigation>
  >();

  const index = {
    articlesByPath,
    logo: shared.logo && withBase(base, shared.logo),
    links,
    search: shared.search,
    locales,
    getNavigation(items = shared.nav) {
      const cached = navigation.get(items);

      if (cached) {
        return cached;
      }
      const result = resolveNavigation(articlesByPath, base, items);

      navigation.set(items, result);

      return result;
    },
  };

  pageIndexes.set(pages, index);

  return index;
}

/**
 * 解析文档主题所需的站点、导航、语言与搜索数据。
 *
 * @param input - 站点上下文数据。
 * @returns 主题布局使用的数据集合。
 * @throws 站点或页面数据不合法时抛出错误。
 */
export function resolveDocs(input: DocsInput) {
  const { site, page, pages } = input;
  const index = pageIndexes.get(pages) ?? indexDocs(pages, site.base);
  const frontmatter = page.frontmatter as DocsFrontmatter;
  const currentLocale = index.locales.find(locale =>
    within(page.path, locale.path),
  );
  const home = currentLocale ? currentLocale.home?.url : site.base;
  const homeNav = (
    currentLocale?.home?.frontmatter as DocsFrontmatter | undefined
  )?.nav;
  const lang = currentLocale?.lang ?? site.lang;
  const code = lang ? new Intl.Locale(lang).language : 'en';
  const text = UI_TEXT[code as keyof typeof UI_TEXT] ?? UI_TEXT.en;
  const isHome = page.path === (currentLocale?.path ?? '/');
  const layout =
    frontmatter.layout === undefined
      ? isHome
        ? 'home'
        : 'doc'
      : frontmatter.layout;

  if (layout !== false && !['home', 'doc', 'page'].includes(layout)) {
    throw new Error(`Invalid layout for ${page.path}: ${layout}`);
  }
  const { hero, features } = frontmatter;

  if (
    hero !== undefined &&
    (!hero || typeof hero !== 'object' || Array.isArray(hero))
  ) {
    throw new Error(
      'hero must be an object with title, description, image or actions.',
    );
  }

  if (hero?.title !== undefined && typeof hero.title !== 'string') {
    throw new Error('hero.title must be a string.');
  }

  if (hero?.description !== undefined && typeof hero.description !== 'string') {
    throw new Error('hero.description must be a string.');
  }

  if (
    hero?.image !== undefined &&
    (!hero.image ||
      typeof hero.image.src !== 'string' ||
      typeof hero.image.alt !== 'string')
  ) {
    throw new Error('hero.image requires src and alt.');
  }

  if (hero?.actions !== undefined && !Array.isArray(hero.actions)) {
    throw new Error('hero.actions requires links with label and href.');
  }
  const actions = hero?.actions?.map(action => {
    if (!action || !hasLabel(action.label) || !hasLabel(action.href)) {
      throw new Error('hero.actions requires links with label and href.');
    }
    return { label: action.label, href: withBase(site.base, action.href) };
  });

  if (
    features !== undefined &&
    (!Array.isArray(features) ||
      features.some(
        feature =>
          !feature ||
          typeof feature.title !== 'string' ||
          !feature.title.trim() ||
          typeof feature.description !== 'string',
      ))
  ) {
    throw new Error(
      'features must be an array of entries with title and description.',
    );
  }
  const suffix = currentLocale
    ? page.path.slice(currentLocale.path.length)
    : '';
  const languages = index.locales.map(locale => ({
    lang: locale.lang,
    label: locale.label,
    current: locale === currentLocale,
    url: index.articlesByPath.get(locale.path + suffix)?.url,
  }));
  const search =
    index.search === undefined
      ? site.search
        ? { provider: 'local' as const }
        : false
      : index.search;

  if (search !== false) {
    if (!search || !['local', 'algolia'].includes(search.provider)) {
      throw new Error('search.provider must be local or algolia.');
    }

    if (search.provider === 'local' && !site.search) {
      throw new Error(
        'Local search requires search: true in phyllo.config.ts.',
      );
    }

    if (
      search.provider === 'algolia' &&
      (!search.options ||
        !['appId', 'apiKey', 'indexName'].every(key =>
          hasLabel(search.options[key as keyof AlgoliaOptions]),
        ))
    ) {
      throw new Error(
        'Algolia search requires appId, apiKey and indexName in search.options.',
      );
    }
  }

  const { nav, entries, owners, firstPage } = index.getNavigation(homeNav);
  const owner = owners.get(page.path);
  const activeNav =
    owner?.chapter ?? entries.find(entry => entry.href === page.url);

  return {
    site: { ...site, logo: index.logo, links: index.links },
    page,
    frontmatter,
    hero: hero && {
      ...hero,
      image: hero.image && {
        ...hero.image,
        src: withBase(site.base, hero.image.src),
      },
      actions,
    },
    layout,
    languages,
    lang,
    text,
    isHome,
    firstPage,
    previous: owner?.previous,
    next: owner?.next,
    breadcrumbs: owner?.groups ?? (activeNav ? [activeNav.label] : []),
    nav,
    activeNav,
    sections: owner?.chapter.sidebar ?? [],
    home,
    searchDirectory: currentLocale
      ? decodeURIComponent(currentLocale.path.slice(1))
      : '',
    search,
  };
}
