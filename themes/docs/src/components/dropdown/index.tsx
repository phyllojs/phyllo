import { type ReactNode, useId, useRef } from 'react';

import { Icon } from '../icon';
import { closeOnFocusLeave, closeOnLink } from '../menu';

import './style.css';

/**
 * 可键盘操作的下拉菜单，使用 Popover API 展开。
 */
export function Dropdown({
  label,
  icon,
  active,
  children,
}: {
  label: string;
  icon?: ReactNode;
  active?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const menu = useRef<HTMLUListElement>(null);

  return (
    <div
      className="dropdown"
      onBlur={closeOnFocusLeave}
      onKeyDown={event => {
        const { key, target } = event;
        const list = menu.current;

        if (!list || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
          return;
        }
        event.preventDefault();

        if (target instanceof HTMLButtonElement) {
          list.showPopover({ source: target });
        }

        const links = Array.from(
          list.querySelectorAll<HTMLAnchorElement>('a[href]'),
        );

        if (key === 'Home' || key === 'End') {
          links.at(key === 'Home' ? 0 : -1)?.focus();

          return;
        }

        const index = links.findIndex(link => link === target);
        const next =
          key === 'ArrowDown'
            ? (index + 1) % links.length
            : Math.max(index, 0) - 1;

        links.at(next)?.focus();
      }}
    >
      <button
        className={`header-control${icon ? ' icon-button' : ''}`}
        type="button"
        popoverTarget={id}
        aria-label={icon ? label : undefined}
        data-active={active || undefined}
      >
        {icon ? (
          icon
        ) : (
          <>
            {label}
            <Icon name="chevron-down" />
          </>
        )}
      </button>
      <ul
        ref={menu}
        id={id}
        className="dropdown-menu"
        popover="auto"
        aria-label={label}
        onClick={closeOnLink}
      >
        {children}
      </ul>
    </div>
  );
}
