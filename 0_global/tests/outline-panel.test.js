import { PageTabs } from '../src/outline/panel.js';
import { LabeledButton } from '../src/ui/icons.js';
import { applySettings, settingKeys } from '../src/config/settings.js';
import { configureScroll, scrollSettings } from '../src/list/scroll.js';
import { TreeNode, treeSettings } from '../src/list/tree.js';
import { generateHierarchyCss } from '../src/ui/hierarchy.js';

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

const chosen = [];
const tabs = collect(PageTabs({ pages: ['outline', 'workspace', 'settings'], page: 'settings', setPage: name => chosen.push(name) })).filter(node => node.type === LabeledButton);
expect(tabs.map(node => [node.props.icon, node.props.text]), [['listTree', '大綱'], ['folder', '工作區'], ['settings', '設定']], '頂部依序為大綱、工作區、設定，各自帶圖示');
expect(tabs.map(node => node.props.class), ['outline-tab', 'outline-tab', 'outline-tab active'], '目前分頁加上 active');
tabs[0].props.onClick();
expect(chosen, ['outline'], '點分頁切換到該頁');

const projectSettings = 'path,value\n功能/專案鍵,projectKey: 1\n';
const keys = settingKeys(projectSettings);
assert('功能/專案鍵' in keys && '樣式/主題/顏色組' in keys, '鍵名對照表包含全域與專案的鍵');

const { constants, values } = applySettings({ defaultSettings: projectSettings, userValues: { '功能/專案鍵': 'projectKey: 3' } });
expect([constants.projectKey, values['功能/專案鍵'], values['樣式/主題/顏色組'].startsWith('--red: #ff6666;')], [3, 'projectKey: 3', true], '使用者的值覆蓋專案預設，回傳合併後的所有值');

const rowOf = (depth) => collect(TreeNode({ depth, row: 'x' })).find(node => node.props?.class?.includes('tree-row'));
configureScroll({ stickyScrollLevels: 2 });
expect([0, 1, 2, 3].map(depth => rowOf(depth).props.class.includes('sticky')), [true, true, false, false], '深度小於固定層數的列才固定在頂端');
expect(rowOf(3).props.style['--tree-depth'], 3, '列帶有深度變數，用來計算固定位置');
const flatRow = collect(TreeNode({ depth: 0, row: 'x', sticky: false })).find(node => node.props?.class?.includes('tree-row'));
assert(!flatRow.props.class.includes('sticky'), 'sticky 為假時不固定，供分頁顯示使用');
configureScroll({ stickyScrollLevels: 0 });
assert(!rowOf(0).props.class.includes('sticky'), '固定層數為 0 時不固定');
configureScroll({ stickyScrollLevels: 'abc' });
expect(scrollSettings.value.stickyLevels, 5, '固定層數不是數字時使用預設 5 層');

applySettings({ defaultSettings: 'path,value\n功能/分頁,stickyScrollLevels: 3\n' });
expect(scrollSettings.value.stickyLevels, 3, '套用設定時同步固定層數');
applySettings({});
expect([scrollSettings.value, treeSettings.value], [{ paged: true, stickyLevels: 9 }, { iconTheme: 'material', workspaceCounts: true, newFileName: '未命名.md', newFileColumn: 'name' }], '全域預設分頁顯示、固定 9 層、圖示主題為 material、顯示工作區數量');
applySettings({ defaultSettings: 'path,value\n功能/面板/工作區/項目數量,workspaceCounts: 0\n' });
assert(treeSettings.value.workspaceCounts === false, '工作區數量設為 0 時關閉統計');
applySettings({});

const hierarchyCss = generateHierarchyCss();
const guideRules = hierarchyCss.split('\n').filter(line => line.includes('::before'));
expect(guideRules.length, 9, '導引線依深度共 9 層');
assert(guideRules.every(line => line.includes('.tree-children')) && !hierarchyCss.includes('.outline-children'), '導引線選擇器使用共用的 .tree-children');
expect(guideRules[1].split('{')[0].trim(), '.tree-children .tree-children::before', '第二層巢狀的選擇器');
