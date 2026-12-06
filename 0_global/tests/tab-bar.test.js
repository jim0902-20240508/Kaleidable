import { settings, settingsFromConstants } from '../src/tabs/state.js';
import { TabBar, TabContent, moveTabIds, tabTooltip } from '../src/tabs/tab-bar.js';

const assert = (condition, message) => {
  if (!condition) {
    console.log('FAIL', message);
    process.exitCode = 1;
  } else {
    console.log('ok', message);
  }
};

assert(settings.value.columns === 1 && settings.value.wheelStep === 5, '未設定時切換器使用內建預設');
assert(settingsFromConstants({ copyFormat: '路徑', direction: 'Z' }).copyFormat === 'path' && settingsFromConstants({ direction: 2 }).isZFlow, '常數換算成設定');

const collect = (node, found = []) => {
  if (Array.isArray(node)) node.forEach(child => collect(child, found));
  else if (node && typeof node === 'object') {
    found.push(node);
    collect(node.props?.children, found);
  }
  return found;
};
const tabs = [{ id: 1, title: 'a.md', path: 'D:/a.md' }, { id: 2, title: 'b.md', dirty: true }];
const bar = TabBar({ tabs, activeId: 2, onActivate: () => {}, onClose: () => {}, onAdd: () => {} });
const tabNodes = collect(bar).filter(node => typeof node.type === 'function' && 'isActive' in node.props);
assert(tabNodes.length === 2 && tabNodes[1].props.isActive === true && tabNodes[0].props.isActive === false, '分頁列標出目前分頁');
assert(collect(bar).some(node => node.props?.class === 'tab-bar-add'), '有 onAdd 時顯示新增鈕');
const withoutAdd = TabBar({ tabs, activeId: 1, onActivate: () => {}, onClose: () => {} });
assert(!collect(withoutAdd).some(node => node.props?.class === 'tab-bar-add'), '沒有 onAdd 時不顯示新增鈕');

const groups = [{ id: 1, pinned: true }, { id: 2, pinned: true }, { id: 3 }, { id: 4 }, { id: 5 }];
assert(JSON.stringify(moveTabIds(groups, 5, 3, true)) === '[1,2,5,3,4]', '拖曳分頁移到目標前');
assert(JSON.stringify(moveTabIds(groups, 1, 2, false)) === '[2,1,3,4,5]', '釘選分頁在釘選群組內移動');
assert(moveTabIds(groups, 3, 2, false) === null && moveTabIds(groups, 1, 3, true) === null, '不能跨越釘選與未釘選群組');
const pinnedNodes = collect(TabContent({ tab: { id: 1, title: 'a', pinned: true }, onClose: () => {} }));
const normalNodes = collect(TabContent({ tab: { id: 2, title: 'b' }, onClose: () => {} }));
assert(normalNodes.some(node => node.props?.class === 'tab-bar-close'), '一般分頁有關閉鈕');
assert(![bar, normalNodes, pinnedNodes].some(nodes => collect(nodes).some(node => node.type !== TabContent && typeof node.type === 'string' && node.props?.title)), '不使用瀏覽器的 title 提示');
assert(tabTooltip({ fullPath: 'D:/x/a.md', path: 'a.md', title: 'a' }) === 'D:/x/a.md' && tabTooltip({ path: 'a.md', title: 'a' }) === 'a.md' && tabTooltip({ title: 'a' }) === 'a', '提示框依序用絕對路徑、路徑、標題');
assert(!pinnedNodes.some(node => node.props?.class === 'tab-bar-close') && pinnedNodes.some(node => node.props?.class === 'tab-bar-pin'), '釘選分頁顯示圖釘，沒有關閉鈕');
