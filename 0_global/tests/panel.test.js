import { ConfigPanel, createConfigPanelState, languageSuggestions } from '../src/sources/panel.js';
import { entriesFromPaths, prioritySources } from '../src/sources/sources.js';
import { AUTO_LANGUAGE, availableLanguages, chooseLanguage, language, languageName } from '../src/config/locales.js';
import { LabeledButton } from '../src/ui/icons.js';
import { SortableList } from '../src/list/sortable-list.js';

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

const entries = [
  { path: 'top.yaml', enabled: true },
  { path: 'off.yaml', enabled: false },
  { path: '', enabled: true },
  { path: 'picked.yaml', enabled: true, text: 'a: 1' },
  { path: 'bottom.yaml', enabled: true }
];
expect(prioritySources(entries).map(entry => entry.path), ['bottom.yaml', 'picked.yaml', 'top.yaml'], '只取勾選且有內容的列，上方排最後以覆蓋前面');

expect(entriesFromPaths('a.yaml; b.yaml'), [{ path: 'b.yaml', enabled: true }, { path: 'a.yaml', enabled: true }], '舊字串轉清單時反轉，保持後者優先');
expect(entriesFromPaths(''), [], '空字串沒有任何列');

const state = createConfigPanelState({ lists: { settings: entries, hotkeys: [{ path: 'keys.csv', enabled: true }] } });
expect([Object.keys(state.lists.value), state.lists.value.settings.length, state.languageChoice.value], [['locales', 'settings', 'hotkeys'], 5, AUTO_LANGUAGE], '面板狀態預設值');

assert(availableLanguages.value.includes('zh-TW') && availableLanguages.value.includes('en'), '語言選項來自語言檔');
expect(languageName('en'), 'English', '語言以自己的名稱顯示');
const collect = (node, found = []) => {
  if (Array.isArray(node)) node.forEach(child => collect(child, found));
  else if (node && typeof node === 'object') {
    found.push(node);
    collect(node.props?.children, found);
  }
  return found;
};
const panel = ConfigPanel({ state, onReload: () => {} });
const components = collect(panel).filter(node => typeof node.type === 'function');
const groups = components.filter(node => node.props.kind);
expect(groups.map(node => node.props.kind), ['locales', 'settings', 'hotkeys'], '三個清單區塊依序排列');
const renderList = (group) => {
  const list = group.type(group.props);
  return collect(list.type(list.props));
};
const sortableOf = (group) => renderList(group).find(node => node.type === SortableList);
const rows = groups.flatMap(group => sortableOf(group).props.items);
expect(rows.length, 6, '每個檔案一列');
const LANGUAGE_OPTIONS = [{ value: AUTO_LANGUAGE, label: '自動' }, { value: 'en', label: 'English', note: 'en' }, { value: 'ja', label: '日本語', note: 'ja' }];
expect(languageSuggestions('English', LANGUAGE_OPTIONS, 'English').items.map(item => item.value), [AUTO_LANGUAGE, 'en', 'ja'], '語言欄位文字等於目前語言時列出全部');
expect(languageSuggestions('JA', LANGUAGE_OPTIONS, 'English').items.map(item => [item.value, item.insert]), [['ja', '日本語']], '依代碼篩選，套用時填入語言名稱');
expect(languageSuggestions('engl', LANGUAGE_OPTIONS, '自動').items.map(item => item.value), ['en'], '依名稱篩選');
const isButton = (node) => node.type === 'button' || node.type === LabeledButton;
const buttonCount = (vnode) => collect(vnode).filter(node => isButton(node)).length;
const groupButtons = (props) => {
  const sortable = sortableOf({ type: groups[0].type, props: { ...groups[0].props, ...props } });
  const extra = sortable.props.actions ? collect(sortable.props.actions([])).filter(node => isButton(node)).length : 0;
  const add = sortable.props.addText && typeof sortable.props.createItem === 'function' ? 1 : 0;
  return add + extra;
};
expect([buttonCount(panel), groupButtons({}), groupButtons({ onPickFiles: () => {} })], [1, 1, 2], '重載只有一個；有 onPickFiles 時各區塊才顯示選取檔案');

chooseLanguage(AUTO_LANGUAGE, 'en-GB');
expect(language.value, 'en', '自動時跟隨系統語言');
chooseLanguage('zh-TW', 'en-GB');
expect(language.value, 'zh-TW', '手動選擇優先於系統語言');

const texts = (vnode) => collect(vnode).flatMap(node => [node.props?.children].flat()).filter(child => typeof child === 'string');
const reportState = createConfigPanelState({ lists: { settings: [{ path: 'a.yaml', enabled: true }, { path: 'b.yaml', enabled: true }, { path: 'c.yaml', enabled: false }] } });
reportState.status.value = {
  ok: false,
  headline: '1 個失敗',
  kinds: { settings: { ok: true, text: '1 個・套用 3 項設定' }, locales: { ok: true, text: '內建' }, hotkeys: { ok: true, text: '內建' } },
  files: { 'settings:0': { path: 'a.yaml', ok: true }, 'settings:1': { path: 'b.yaml', ok: false, error: 'missing' }, 'settings:2': { path: 'c.yaml', ok: true } }
};
const HOOK_COMPONENTS = ['LanguageField', 'PathInput'];
const expandNode = (node) => {
  if (node.type === SortableList) return [node, ...node.props.items.flatMap((item, index) => expand(node.props.renderItem(item, index)))];
  return typeof node.type === 'function' && !HOOK_COMPONENTS.includes(node.type.name) && node.type !== LabeledButton ? [node, ...expand(node.type(node.props))] : [node];
};
const expand = (vnode) => collect(vnode).flatMap(expandNode);
const reportNodes = expand(ConfigPanel({ state: reportState, onReload: () => {} }));
const reportTexts = reportNodes.flatMap(node => [node.props?.children].flat()).filter(child => typeof child === 'string');
const marks = reportNodes.filter(node => String(node.props?.class || '').startsWith('config-panel-mark')).map(node => node.props.children);
assert(['1 個失敗', '1 個・套用 3 項設定', '內建', 'missing'].every(text => reportTexts.includes(text)), '標題、小標、輸入框旁就近顯示結果');
expect(marks, ['✓', '✗'], '啟用的列顯示 ✓／✗，停用的列不顯示');
assert(!reportNodes.some(node => String(node.props?.class || '').includes('config-panel-report')), '下方不再有報告區塊');

const extra = { type: 'p', props: { class: 'extra' } };
const withChildren = collect(ConfigPanel({ state, onReload: () => {}, children: extra }));
const order = withChildren.filter(node => node === extra || node.props?.kind || String(node.props?.class || '').includes('primary'));
expect(order.map(node => node.props.kind || node.props.class), ['locales', 'settings', 'hotkeys', 'extra', 'config-panel-button primary'], 'children 放在三個清單之後、重載之前');
const ruleState = createConfigPanelState({ lists: { formats: [] } });
ruleState.kinds.value = ['locales', 'settings', 'hotkeys', 'formats'];
const ruleOrder = collect(ConfigPanel({ state: ruleState, onReload: () => {}, children: extra })).filter(node => node === extra || node.props?.kind);
expect(ruleOrder.map(node => node.props.kind || node.props.class), ['locales', 'settings', 'hotkeys', 'extra', 'formats'], '專案登記的清單放在 children（工作區）之後');

const pathList = sortableOf(groups[0]);
expect(pathList.props.createItem(), { path: '', enabled: true }, '新增的列為空白路徑且啟用');
