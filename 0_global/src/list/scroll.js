import { signal } from '@preact/signals';

const DEFAULT_SCROLL_SETTINGS = { paged: false, stickyLevels: 5 };

export const scrollSettings = signal(DEFAULT_SCROLL_SETTINGS);

export function configureScroll({ paged, stickyScroll, stickyScrollLevels } = {}) {
  const levels = Number(stickyScrollLevels);
  const known = Number.isFinite(levels) && levels >= 0 ? levels : DEFAULT_SCROLL_SETTINGS.stickyLevels;
  scrollSettings.value = { paged: paged === true, stickyLevels: stickyScroll === false ? 0 : known };
}
