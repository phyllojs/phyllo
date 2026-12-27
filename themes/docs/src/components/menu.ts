import type { FocusEvent, MouseEvent } from 'react';

/** 键盘焦点移出整组时收起菜单，点击空白处由浏览器处理。 */
export function closeOnFocusLeave({
  currentTarget,
  relatedTarget,
}: FocusEvent<HTMLElement>) {
  if (relatedTarget && !currentTarget.contains(relatedTarget)) {
    currentTarget.querySelector<HTMLElement>(':popover-open')?.hidePopover();
  }
}

/** 选中链接时收起菜单，保留链接的默认跳转行为。 */
export function closeOnLink({
  currentTarget,
  target,
}: MouseEvent<HTMLElement>) {
  if (target instanceof Element && target.closest('a[href]')) {
    currentTarget.hidePopover();
  }
}
