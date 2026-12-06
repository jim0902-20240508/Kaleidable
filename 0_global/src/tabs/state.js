import { batch, computed, signal } from '@preact/signals';

const toCount = (value, min) => Math.max(min, parseInt(String(value), 10) || min);
const matches = (value, ...accepted) => accepted.some(candidate => String(value) === String(candidate));

export function settingsFromConstants(constants = {}) {
  return {
    columns: toCount(constants.columns, 1),
    isZFlow: matches(constants.direction, 2, 'Z'),
    visibleRows: toCount(constants.visibleRows ?? 30, 1),
    gapY: toCount(constants.gapY, 0),
    titleSize: toCount(constants.itemTitleSize ?? 12, 8),
    pathSize: toCount(constants.itemSubtitleSize ?? 11, 8),
    paddingY: toCount(constants.gapInnerY ?? 2, 0),
    showPath: constants.showPath === true,
    showIcon: constants.showIcon !== false,
    showIndexPath: constants.showIndexPath !== false,
    showIndexMru: constants.showIndexMru !== false,
    copyFormat: matches(constants.copyFormat, 2, '路徑') ? 'path' : matches(constants.copyFormat, 1, '標題') ? 'title' : 'both',
    closeOnHoverOnly: matches(constants.closeButtonTiming, 2, '懸停時顯示'),
    wheelStep: toCount(constants.wheelStep ?? 5, 0)
  };
}

export const settings = signal(settingsFromConstants());
export const isOpen = signal(false);
export const tabs = signal([]);
export const mruTabs = signal([]);
export const selectedIndex = signal(0);
export const scrollRequest = signal(0);

export const mruRank = computed(() => new Map(mruTabs.value.map((tab, index) => [String(tab.id), index + 1])));

export const platform = {
  getTabs: async () => [],
  activate: async () => {},
  close: async () => {},
  onOpen: () => {},
  onClose: () => {},
  clipboardContainer: null
};

export const sameTab = (a, b) => String(a?.id) === String(b?.id);

export function configure(options) {
  Object.assign(platform, options);
}

export function select(index, scroll) {
  batch(() => {
    selectedIndex.value = index;
    if (scroll) scrollRequest.value++;
  });
}
