export const base = __BASE__;
export const reload = __RELOAD__;

import.meta.hot.accept(({ base: next, reload }) => {
  if (base !== next) {
    const path = location.pathname.slice(base.length);

    location.replace(next + path + location.search + location.hash);
  } else if (reload || document.querySelector('[data-phyllo-error]')) {
    location.reload();
  }
});
