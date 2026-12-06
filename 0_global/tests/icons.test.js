import { ButtonLabel, ICONS, Icon, applyButtonDisplay, buttonDisplayMode } from '../src/ui/icons.js';
import { applySettings } from '../src/config/settings.js';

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

expect([1, 2, 3, '2', 0, 'x', undefined].map(buttonDisplayMode), ['icon', 'text', 'both', 'text', 'both', 'both', 'both'], '1、2、3 對應只有圖示、只有文字、兩者都有，其他值當作兩者都有');

const root = { dataset: {} };
applyButtonDisplay(1, root);
expect(root.dataset.buttonDisplay, 'icon', '把顯示模式寫到根節點的 data-button-display');
expect(root.dataset.menuButtonDisplay, 'both', '沒有指定選單顯示時，選單預設兩者都有');
applyButtonDisplay(1, root, 2);
expect([root.dataset.buttonDisplay, root.dataset.menuButtonDisplay], ['icon', 'text'], '選單顯示寫到 data-menu-button-display，與按鈕顯示各自獨立');

const label = collect(ButtonLabel({ icon: 'search', text: '搜尋' }));
const spans = label.filter(node => node.type === 'span').map(node => node.props.class);
expect(spans, ['global-button-icon', 'global-button-text'], '按鈕標籤包含圖示與文字兩個區塊');
assert(label.some(node => node.type === Icon && node.props.name === 'search'), '圖示區塊使用 Icon 元件');
assert(label.some(node => node.props?.children === '搜尋'), '文字區塊顯示傳入的文字');

expect(Icon({ name: 'search' }).props.dangerouslySetInnerHTML.__html, ICONS.search, 'Icon 輸出 ICONS 中的圖形');
expect(Icon({ name: '不存在' }).props.dangerouslySetInnerHTML.__html, '', '找不到圖示時輸出空的 svg');

const { constants } = applySettings({ userValues: { '功能/按鈕': 'buttonDisplay: 2' } });
expect(constants.buttonDisplay, 2, '總設定檔可以覆寫按鈕顯示模式');
