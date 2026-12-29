import { withBase } from 'phyllo';

import { ColorSchemeToggle } from '../components/color-scheme';
import { Dropdown } from '../components/dropdown';
import { Icon, LINK_ICON_LABELS } from '../components/icon';
import { Search } from '../components/search';
import { useDocs } from '../hooks/use-docs';

/**
 * 站点头部：品牌、主导航、搜索、明暗切换、语言与外链。
 */
export function Header() {
  const { site, page, home, nav, activeNav, languages, search, text } =
    useDocs();

  return (
    <header className="docs-header">
      <a className="docs-brand" href={home && withBase(site.base, home)}>
        {site.logo && (
          <img
            src={withBase(site.base, site.logo)}
            alt=""
            width="28"
            height="28"
          />
        )}
        <span>{site.title ?? 'Docs'}</span>
      </a>

      {nav.length ? (
        <nav className="header-nav" aria-label={text.navigation}>
          {nav.map((link, index) =>
            'items' in link ? (
              <Dropdown
                key={index}
                label={link.label}
                active={link.items.some(entry => entry === activeNav)}
              >
                {link.items.map((entry, index) => (
                  <li key={index}>
                    <a
                      href={withBase(site.base, entry.href)}
                      aria-current={
                        activeNav === entry
                          ? page.url === entry.href
                            ? 'page'
                            : 'true'
                          : undefined
                      }
                    >
                      {entry.label}
                    </a>
                  </li>
                ))}
              </Dropdown>
            ) : (
              <a
                className="header-control"
                href={withBase(site.base, link.href)}
                key={index}
                aria-current={
                  activeNav === link
                    ? page.url === link.href
                      ? 'page'
                      : 'true'
                    : undefined
                }
              >
                {link.label}
              </a>
            ),
          )}
        </nav>
      ) : null}
      <div className="header-actions">
        {search && <Search search={search} />}
        <ColorSchemeToggle dark={text.dark} light={text.light} />
        {languages.length > 1 && (
          <Dropdown label={text.language} icon={<Icon name="language" />}>
            {languages.map(language => (
              <li key={language.lang}>
                <a
                  className="language-option"
                  href={language.url && withBase(site.base, language.url)}
                  lang={language.lang}
                  hrefLang={language.lang}
                  aria-current={language.current ? 'true' : undefined}
                  aria-disabled={!language.url || undefined}
                >
                  <span>{language.label}</span>
                  {language.current && <Icon name="check" />}
                </a>
              </li>
            ))}
          </Dropdown>
        )}
        {site.links?.map(link => (
          <a
            className="header-control icon-button"
            aria-label={LINK_ICON_LABELS[link.icon]}
            key={link.href}
            href={withBase(site.base, link.href)}
          >
            <Icon name={link.icon} />
          </a>
        ))}
      </div>
    </header>
  );
}
