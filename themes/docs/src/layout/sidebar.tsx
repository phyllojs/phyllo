import { withBase } from 'phyllo';
import { useId } from 'react';

import { Icon } from '../components/icon';
import { closeOnFocusLeave, closeOnLink } from '../components/menu';
import { type SidebarEntry } from '../hooks/docs-data';
import { useDocs } from '../hooks/use-docs';

/**
 * 渲染侧边栏条目，嵌套分组递归展开。
 */
function SidebarItems({ items }: { items: SidebarEntry[] }) {
  const { site, page } = useDocs();

  return (
    <ul>
      {items.map((entry, index) => (
        <li key={'href' in entry ? entry.href : index}>
          {'items' in entry ? (
            <>
              <span className="sidebar-label">{entry.label}</span>
              <SidebarItems items={entry.items} />
            </>
          ) : (
            <a
              href={withBase(site.base, entry.href)}
              aria-current={entry.href === page.url ? 'page' : undefined}
            >
              {entry.label}
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

/** 切回桌面布局时退出顶层，让目录回到侧栏。 */
function observeToggle(button: HTMLButtonElement) {
  const observer = new ResizeObserver(() => {
    const menu = button.popoverTargetElement;

    if (!button.checkVisibility() && menu instanceof HTMLElement) {
      menu.hidePopover();
    }
  });

  observer.observe(button);

  return () => observer.disconnect();
}

/** 移动端展开目录，桌面端常驻侧栏。 */
export function Sidebar() {
  const { text, sections } = useDocs();
  const id = useId();

  return (
    <nav
      aria-label={text.menu}
      className="docs-sidebar"
      onBlur={closeOnFocusLeave}
    >
      <button
        ref={observeToggle}
        className="sidebar-toggle"
        type="button"
        popoverTarget={id}
      >
        {text.menu}
        <Icon name="plus" />
        <Icon name="minus" />
      </button>
      <div
        id={id}
        className="sidebar-content"
        popover="auto"
        onClick={closeOnLink}
      >
        {sections.map((group, index) => (
          <section className="sidebar-group" key={index}>
            <h2>{group.label}</h2>
            <SidebarItems items={group.items} />
          </section>
        ))}
      </div>
    </nav>
  );
}
