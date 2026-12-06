import { closeContextMenu, contextMenuState, fitMenuPosition, nextEnabledIndex, openContextMenu } from '../src/popup/context-menu.js';
import { createEditMode } from '../src/list/edit-mode.js';
import { TreeHeader } from '../src/outline/panel.js';
import { LabeledButton } from '../src/ui/icons.js';
import { SearchInput } from '../src/list/search-input.js';
import { Pager } from '../src/paging/pager.js';
import { HOTKEYS } from '../src/generated/hotkeys.js';

const assert = (condition, message) => {
  if (!condition) {
    console.log('FAIL', message);
    process.exitCode = 1;
  } else {
    console.log('ok', message);
  }
};
const expect = (actual, expected, message) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  assert(a === e, `${message}（得到 ${a}）`);
};
const collect = (node, found = []) => {
  if (Array.isArray(node)) node.forEach(child => collect(child, found));
  else if (node && typeof node === 'object') {
    found.push(node);
    collect(node.props?.children, found);
  }
  return found;
};

const viewport = { width: 800, height: 600 };
const size = { width: 160, height: 120 };
expect(fitMenuPosition({ x: 100, y: 100 }, size, viewport), { x: 100, y: 100 }, '空間足夠時選單放在游標位置');
expect(fitMenuPosition({ x: 750, y: 550 }, size, viewport), { x: 590, y: 430 }, '超出右下角時往左上翻轉');
expect(fitMenuPosition({ x: 100, y: 50 }, { width: 160, height: 700 }, viewport), { x: 100, y: 4 }, '比視窗高時貼齊上緣');

const items = [{ text: 'a' }, { text: 'b', disabled: true }, { text: 'c' }];
expect([nextEnabledIndex(items, -1, 1), nextEnabledIndex(items, 0, 1), nextEnabledIndex(items, 2, 1), nextEnabledIndex(items, 0, -1)], [0, 2, 0, 2], '方向鍵跳過停用項目並循環');
expect(nextEnabledIndex([{ disabled: true }], 0, 1), -1, '全部停用時沒有可選項目');

openContextMenu({ x: 10, y: 20, items: [{ text: 'a' }, null, false] });
expect([contextMenuState.value.items.length, contextMenuState.value.activeIndex], [1, -1], '開啟選單時略過空項目，預設沒有選中項目');
closeContextMenu();
expect(contextMenuState.value, null, '關閉選單');
openContextMenu({ x: 0, y: 0, items: [] });
expect(contextMenuState.value, null, '沒有項目時不開啟');

openContextMenu({ x: 0, y: 0, items: [{ text: 'a', command: 'tree.rename' }, { text: 'b', submenu: [{ text: 'c', command: 'tree.duplicate' }] }, { text: 'd', submenu: [] }] });
expect(contextMenuState.value.items.map(item => [item.hotkey || '', !!item.disabled]), [['F2', false], ['Ctrl+D', false], ['', true]], '熱鍵由指令帶出，子選單列出子項目熱鍵，沒有子項目時停用');
closeContextMenu();

const storage = { data: {}, getItem(key) { return this.data[key] ?? null; }, setItem(key, value) { this.data[key] = value; } };
const editMode = createEditMode('edit', storage);
expect(editMode.active.value, false, '編輯模式預設關閉');
editMode.toggle();
expect([editMode.active.value, storage.data.edit, createEditMode('edit', storage).active.value], [true, 'true', true], '切換後存進 sessionStorage，重新建立時還原');
expect(createEditMode('edit', null).active.value, false, '沒有儲存空間時仍可使用');

const toggled = [];
const header = (props) => collect(TreeHeader({ searchText: '', placeholder: '', onSearch() {}, onReset() {}, onCopy() {}, level: 1, ...props }))
  .filter(node => node.type === LabeledButton)
  .map(node => node.props);
const toolbarOrder = props => collect(TreeHeader({ searchText: '', placeholder: '', onSearch() {}, onCopy() {}, level: 1, ...props })).map(node => node.type).filter(type => [SearchInput, Pager, LabeledButton].includes(type)).map(type => type.name);
expect(toolbarOrder({ pager: { current: 0, count: 1, onPage() {} } }), ['SearchInput', 'Pager', 'LabeledButton'], '分頁列在搜尋框與「⋯」之間');
expect(toolbarOrder({}), ['SearchInput', 'LabeledButton'], '連續捲動時沒有分頁列');
const menuItems = (props) => {
  header(props)[0].onClick({ currentTarget: { getBoundingClientRect: () => ({ left: 5, bottom: 30 }) } });
  const { items: opened } = contextMenuState.value;
  closeContextMenu();
  return opened;
};
expect(header({}).map(props => [props.class, props.icon, props.active]), [['outline-menu', 'ellipsis', false]], '頂部只有一顆「⋯」按鈕');
expect(menuItems({}).map(item => item.icon), ['rotateCcw', 'copy'], '沒有提供 onToggleEdit 時選單沒有編輯模式');
expect(menuItems({ onReset: undefined }).map(item => item.icon), ['copy'], '沒有提供 onReset 時選單沒有重置');
expect(menuItems({ onReset: undefined, extraItems: [{ icon: 'listOrdered', text: '編號' }], onToggleEdit() {} }).map(item => item.icon), ['copy', 'listOrdered', 'penLine'], '選單依序為複製、額外項目、編輯模式');
expect(header({ editMode: true, onToggleEdit() {} })[0].active, true, '編輯模式開啟時「⋯」為 active');
const editItem = menuItems({ editMode: true, onToggleEdit: () => toggled.push(1) }).at(-1);
expect(editItem.icon, 'check', '編輯模式開啟時選單項目打勾');
editItem.onSelect();
expect(toggled, [1], '選編輯模式呼叫 onToggleEdit');

expect([HOTKEYS['tree.rename'], HOTKEYS['tree.duplicate'], HOTKEYS['tree.select_all']], [['F2'], ['Mod+D'], ['Mod+A']], '樹狀清單熱鍵：F2 重新命名、Mod+D 複製一份、Mod+A 全選（Mod 在 Windows 為 Ctrl、Mac 為 Cmd）');
