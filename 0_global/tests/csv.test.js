import { readFileSync } from 'node:fs';
import { parseCsv, parseCsvRows, ruleTables, parseHotkeys, parseLocales } from '../src/config/csv.js';
import { addHotkeys, holdModifier, hotkeyText, hotkeys, matchesHotkey, parseHotkey, setCustomHotkeys } from '../src/config/hotkeys.js';
import { applySourceTables, cleanPath, loadSources, normalizeLists } from '../src/sources/sources.js';
import { describeSources } from '../src/config/settings.js';
import { availableLanguages, setLanguage, t } from '../src/config/locales.js';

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
const throws = (fn, message) => {
  try {
    fn();
    assert(false, message);
  } catch {
    assert(true, message);
  }
};
const keyEvent = (key, code, modifiers = {}) => ({ key, code, altKey: false, shiftKey: false, ctrlKey: false, metaKey: false, ...modifiers });

expect(parseCsv('﻿a,b\r\n"x, ""y""","line1\nline2"\n\n'), [['a', 'b'], ['x, "y"', 'line1\nline2']], 'CSV 處理 BOM、引號、跳脫與跨行欄位');
expect(parseCsv('v\na\\nb\nC:\\foo\n\\\\n\nx\\'), [['v'], ['a\nb'], ['C:\\foo'], ['\\n'], ['x\\']], 'CSV 儲存格內 \\n 還原成換行、\\\\ 還原成 \\，其他反斜線不變');

const locales = parseLocales('category,id,zh-TW,en\nitem,save,儲存,Save\nitem,only_tw,只有中文,\n');
expect(locales.LANGUAGES, ['zh-TW', 'en'], '語言欄從標題列取得');
expect(locales.STRINGS['item.only_tw'], { 'zh-TW': '只有中文' }, '空白翻譯不存入');
throws(() => parseLocales('category,key,zh-TW\na,b,一\n'), '缺少 id 欄時報錯');
throws(() => parseLocales('category,id,en\na,b,one\n'), '缺少 zh-TW 欄時報錯');
throws(() => parseLocales('category,id,zh-TW\na,b,一\na,b,二\n'), 'id 重複時報錯');
throws(() => parseLocales('category,id,zh-TW\nA,b,一\n'), 'category 大寫時報錯');

expect(parseHotkeys('category,action,hotkey\ntabs,close,Alt+W / Mod+W\n'), { 'tabs.close': ['Alt+W', 'Mod+W'] }, '多組快捷鍵以 / 分隔');
throws(() => parseHotkeys('category,action,keys\ntabs,a,B\n'), '缺少 hotkey 欄時報錯');

expect(parseHotkey('Ctrl+Alt+Q'), { key: 'Q', alt: true, shift: false, ctrl: true, meta: false }, '解析修飾鍵與按鍵');
assert(matchesHotkey(keyEvent('q', 'KeyQ', { altKey: true }), 'tabs.open'), 'Alt+Q 觸發開啟');
assert(!matchesHotkey(keyEvent('Q', 'KeyQ', { altKey: true, shiftKey: true }), 'tabs.open'), 'Alt+Shift+Q 不算開啟');
assert(matchesHotkey(keyEvent('Q', 'KeyQ', { altKey: true, shiftKey: true }), 'tabs.open_reverse'), 'Alt+Shift+Q 觸發反向');
assert(matchesHotkey(keyEvent('œ', 'KeyQ', { altKey: true }), 'tabs.open'), '鍵盤配置不同時以實體按鍵比對');
assert(matchesHotkey(keyEvent('w', 'KeyW', { ctrlKey: true }), 'tabs.close_item'), 'Mod 在 Windows 是 Ctrl');
assert(matchesHotkey(keyEvent('Escape', 'Escape', { altKey: true }), 'tabs.cancel'), '沒有修飾鍵的快捷鍵在按住 Alt 時仍有效');
assert(!matchesHotkey(keyEvent('c', 'KeyC', { ctrlKey: true }), 'tabs.copy'), 'Ctrl+C 不會觸發複製');
expect(holdModifier('tabs.open'), 'Alt', '放開 Alt 就切換');
expect([hotkeyText('tabs.close_item'), hotkeyText('not.exist')], ['Alt+W / Ctrl+W', ''], '熱鍵顯示文字把 Mod 換成 Ctrl，多組以 / 分隔');

setCustomHotkeys({ 'tabs.copy': ['X'] });
assert(matchesHotkey(keyEvent('x', 'KeyX'), 'tabs.copy') && !matchesHotkey(keyEvent('c', 'KeyC'), 'tabs.copy'), '自訂快捷鍵覆蓋內建');
setCustomHotkeys(null);
assert(matchesHotkey(keyEvent('c', 'KeyC'), 'tabs.copy'), '移除自訂後回到內建');
addHotkeys({ 'demo.run': ['F5'] });
addHotkeys({ 'demo.backquote': ['Alt+`'] });
assert(matchesHotkey(keyEvent('Process', 'Backquote', { altKey: true }), 'demo.backquote') && !matchesHotkey(keyEvent('`', 'Backquote'), 'demo.backquote'), '輸入法改變 ` 的按鍵名稱時以實體按鍵比對');
assert('demo.run' in hotkeys.value && matchesHotkey(keyEvent('F5', 'F5'), 'demo.run'), '專案可加入自己的快捷鍵');

const builtinLocales = parseLocales(readFileSync('src/config/locales.csv', 'utf8'));
const builtinHotkeys = parseHotkeys(readFileSync('src/config/hotkeys.csv', 'utf8'));
assert(builtinLocales.STRINGS['config_panel.reload'] && builtinHotkeys['tabs.open'], '內建 CSV 格式正確');

expect(cleanPath('  "D:\\a\\b.yaml" '), 'D:/a/b.yaml', '路徑去除引號與空白，反斜線改成斜線');
expect(normalizeLists({ settings: [{ path: '"x.yaml"', enabled: true }] }).settings[0].path, 'x.yaml', '舊資料中帶引號的路徑自動修正');
expect(normalizeLists({ settings: [{ path: 'a.yaml' }, { path: 'b.yaml', enabled: false }] }).settings.map(entry => entry.enabled), [true, false], '沒有 enabled 欄位的列視為啟用，與清單的外觀一致');

const files = {
  'base-locales.csv': 'category,id,zh-TW,ja\nitem,close,關掉,閉じる\nitem,save,存檔,保存\n',
  'top-locales.csv': 'category,id,zh-TW,ja\nitem,close,關上,\n',
  'top-hotkeys.csv': 'category,action,hotkey\ntabs,copy,Y\n',
  'bottom-hotkeys.csv': 'category,action,hotkey\ntabs,copy,X\ntabs,cancel,Q\n',
  'bad-hotkeys.csv': 'category,action\ntabs,copy\n',
  'settings.csv': 'path,value\n樣式/寬度,3\n',
  'broken.csv': 'path,value\na,1\na,2\n'
};
const readText = async (path) => {
  if (!(path in files)) throw new Error(`missing ${path}`);
  return files[path];
};
const lists = {
  settings: [{ path: '"settings.csv"', enabled: true }, { path: 'broken.csv', enabled: true }],
  locales: [{ path: 'top-locales.csv', enabled: true }, { path: 'base-locales.csv', enabled: true }],
  hotkeys: [
    { path: 'top-hotkeys.csv', enabled: true },
    { path: 'off.csv', enabled: false },
    { path: 'bad-hotkeys.csv', enabled: true },
    { path: 'gone.csv', enabled: true },
    { path: 'bottom-hotkeys.csv', enabled: true }
  ]
};
loadSources(lists, readText).then(({ settingsConfig, tables, report }) => {
  expect(settingsConfig, { '樣式/寬度': '3' }, '帶引號的路徑也能讀到，總設定檔清單合併成設定');
  expect(tables.hotkeys, { 'tabs.copy': ['Y'], 'tabs.cancel': ['Q'] }, '快捷鍵檔上方優先，未勾選的略過');
  expect(report.map(item => [item.kind, item.path, item.ok]), [
    ['settings', 'broken.csv', false], ['settings', 'settings.csv', true],
    ['locales', 'base-locales.csv', true], ['locales', 'top-locales.csv', true],
    ['hotkeys', 'bottom-hotkeys.csv', true], ['hotkeys', 'gone.csv', false], ['hotkeys', 'bad-hotkeys.csv', false], ['hotkeys', 'top-hotkeys.csv', true]
  ], '逐檔回報，路徑重複、讀檔失敗、欄位錯誤都標為失敗');
  const status = describeSources(report, settingsConfig, { '樣式/寬度': {} });
  expect([status.ok, status.summary], [false, '總設定 1 個、語言 2 個、快捷鍵 2 個；3 個失敗'], '摘要列出各種類數量與失敗數');
  expect([status.headline, status.kinds.settings.text, status.kinds.locales.text], ['3 個失敗', '1 個・套用 1 項設定', '2 個'], '標題與各種類的就近說明');
  expect([status.files['settings:1'], status.files['settings:0'].ok], [{ path: 'broken.csv', ok: false, error: report[0].error }, true], '逐檔結果依種類與列的位置查詢');
  const duplicated = describeSources([{ kind: 'locales', index: 0, path: 'a.csv', ok: true }, { kind: 'locales', index: 1, path: 'a.csv', ok: false, error: 'x' }], {}, {});
  expect([duplicated.files['locales:0'].ok, duplicated.files['locales:1'].ok], [true, false], '同一路徑列兩次時各列結果分開');
  const noKnown = describeSources([{ kind: 'settings', index: 0, path: 'a.csv', ok: true }], { 無關: '1' }, {});
  expect([noKnown.ok, noKnown.headline], [false, '已重載，但總設定沒有可用的設定'], '沒有可用設定時標題顯示警告而非已重載');
  const openOnly = describeSources([{ kind: 'settings', index: 0, path: 'a.csv', ok: true }], { '功能/表格/筆記/群組': '章節' }, {}, ['功能/表格']);
  expect([openOnly.ok, openOnly.kinds.settings.text], [true, '1 個・套用 1 項設定'], '自訂區段下的鍵算作已套用');
  const sectionItself = describeSources([{ kind: 'settings', index: 0, path: 'a.csv', ok: true }], { 功能表格: '1' }, {}, ['功能']);
  expect(sectionItself.ok, false, '只比對自訂區段底下的鍵，不比對前綴相同的其他鍵');
  expect(tables.locales.STRINGS['item.close'], { 'zh-TW': '關上', ja: '閉じる' }, '語言檔逐格合併，上方優先');
  applySourceTables(tables);
  assert(availableLanguages.value.includes('ja'), '自訂語言檔可加入新語言');
  setLanguage('ja');
  expect(t('item.save'), '保存', '自訂翻譯生效');
  applySourceTables(null);
  setLanguage('zh-TW');
  expect(t('item.close'), '關閉', '清單清空後回到內建');
  return loadSources([{ path: 'settings.csv', enabled: true }], readText);
}).then(({ settingsConfig, tables }) => {
  expect([settingsConfig, tables], [{ '樣式/寬度': '3' }, { locales: null, hotkeys: null }], '舊格式的單一陣列視為總設定檔清單');
  return loadSources({}, readText);
}).then(({ settingsConfig, tables, report }) => {
  expect([settingsConfig, tables, report], [{}, { locales: null, hotkeys: null }, []], '清單留空時不讀檔，改用編譯產物的內建值');
  const builtin = describeSources(report, settingsConfig, {});
  expect([builtin.summary, builtin.headline, Object.values(builtin.kinds).map(kind => kind.text)], ['總設定 內建、語言 內建、快捷鍵 內建', '已重載', ['內建', '內建', '內建']], '清單留空時標示使用內建值');
});


expect(ruleTables.formats('file,name,columns,types,condition,fg,bg\n,高價,價格; 數量,,價格 >= 100,--red,\n《複習》,空日期,,date;text,=,,--bg-hover\n'), [
  { file: '', name: '高價', columns: ['價格', '數量'], types: [], condition: '價格 >= 100', fg: '--red', bg: '', tagFg: [], tagBg: [], enabled: true },
  { file: '《複習》', name: '空日期', columns: [], types: ['date', 'text'], condition: '=', fg: '', bg: '--bg-hover', tagFg: [], tagBg: [], enabled: true }
], 'formats.csv 解析欄名與型別清單、顏色變數');
expect(ruleTables.formats('file,name,condition\n,全部,\n'), [{ file: '', name: '全部', columns: [], types: [], condition: '', fg: '', bg: '', tagFg: [], tagBg: [], enabled: true }], 'formats.csv 只有必要欄位時其餘留空');
expect(ruleTables.formats('file,name,condition,tag_fg,tag_bg\n,a,,--red,待複習:--yellow;時間:早上:#222;--bg-hover\n').map(rule => [rule.tagFg, rule.tagBg]), [[[{ tag: '', color: '--red' }], [{ tag: '待複習', color: '--yellow' }, { tag: '時間:早上', color: '#222' }, { tag: '', color: '--bg-hover' }]]], 'formats.csv 解析標籤顏色清單：以最後一個冒號切開，只寫顏色時套用所有標籤');
expect([ruleTables.tagColors(''), ruleTables.tagColors('完成:green'), ruleTables.tagColors(':--red'), ruleTables.tagColors('完成')], [[], null, null, null], '標籤顏色清單留空為空陣列，顏色錯誤或缺少標籤時為 null');
expect(parseCsvRows('a,b\n,,\n\n1,2\n'), [['a', 'b'], ['', '', ''], [''], ['1', '2']], 'parseCsvRows 保留整列空白的列');
expect(parseCsv('a,b\n,,\n\n1,2\n'), [['a', 'b'], ['1', '2']], 'parseCsv 略過整列空白的列');
throws(() => ruleTables.formats('file,name,condition,tag_bg\n,a,,red\n'), 'formats.csv 標籤顏色同樣驗證');
expect(ruleTables.formats('file,name,condition,enabled\n,a,,0\n,b,,1\n,c,,\n').map(rule => rule.enabled), [false, true, true], 'formats.csv 的 enabled 欄為 0 時停用，留空為啟用');
expect(ruleTables.replacements('category:category,profile,type:select[text|regex],search:longtext,replace:longtext,enabled\n 甲 / 乙 , 組 ,text, # , x ,\n,組,regex,\\\\nabla,\\n,0\n'), [
  { category: '甲/乙', profile: '組', type: 'text', search: ' # ', replace: ' x ', enabled: true },
  { category: '', profile: '組', type: 'regex', search: '\\nabla', replace: '\n', enabled: false }
], 'replacements.csv 的 search、replace 保留頭尾空白，其他欄位去掉');
throws(() => ruleTables.replacements('category,profile,type,search,replace\n,組,other,a,b\n'), 'replacements.csv 類型錯誤時報錯');
throws(() => ruleTables.replacements('category,profile,type,search,replace\n,,text,a,b\n'), 'replacements.csv 缺少規則組名稱時報錯');
throws(() => ruleTables.replacements('category,profile,type,search\n,組,text,a\n'), 'replacements.csv 缺少 replace 欄時報錯');
throws(() => ruleTables.formats('file,name,fg\n,a,--red\n'), 'formats.csv 缺少 condition 欄時報錯');
throws(() => ruleTables.formats('file,name,condition,fg\n,a,,red\n'), 'formats.csv 顏色不是 -- 開頭的變數時報錯');
throws(() => ruleTables.formats('file,name,condition,bg\n,a,,var(--red)\n'), 'formats.csv 顏色不接受 var()');
expect(ruleTables.formats('file,name,condition,fg,bg\n,a,,#f80,#FF880080\n').map(rule => [rule.fg, rule.bg]), [['#f80', '#FF880080']], 'formats.csv 顏色接受 # 色碼');
throws(() => ruleTables.formats('file,name,condition,fg\n,a,,#ff88zz\n'), 'formats.csv 色碼含非十六進位字元時報錯');
throws(() => ruleTables.formats('file,name,condition,fg\n,a,,#12345\n'), 'formats.csv 色碼長度不對時報錯');

expect(ruleTables.tables('file,hidden,group,widths\n,,,定義:auto-th;舉例:AUTO-TD\n《複習》,章節;術語,章節,章節:120\n'), [
  { file: '', hidden: null, group: null, widths: [['定義', 'auto-th'], ['舉例', 'auto-td']], typeWidths: [], display: [], typeDisplay: [], sorts: null, filters: null },
  { file: '《複習》', hidden: ['章節', '術語'], group: '章節', widths: [['章節', 120]], typeWidths: [], display: [], typeDisplay: [], sorts: null, filters: null }
], 'tables.csv 解析各欄，空白格為 null 以便沿用預設列');
expect(ruleTables.tables('file\n全部\n'), [{ file: '全部', hidden: null, group: null, widths: [], typeWidths: [], display: [], typeDisplay: [], sorts: null, filters: null }], 'tables.csv 只有 file 欄時其餘為 null');
throws(() => ruleTables.tables('hidden\na\n'), 'tables.csv 缺少 file 欄時報錯');
expect(ruleTables.tables('file,sorts,filters\nx, 章節 ↑;術語 ↓ ,價格 >= 1;# 備註 =\n').map(row => [row.sorts, row.filters]), [['章節 ↑;術語 ↓', '價格 >= 1;# 備註 =']], 'tables.csv 的 sorts、filters 保留原始文字，由專案解析');
throws(() => ruleTables.tables('file,widths\n,章節:寬\n'), 'tables.csv 欄寬寫法錯誤時報錯');
expect(ruleTables.tables('file,type_widths\n,number:auto-td;text:AUTO-TH;date:90\n')[0].typeWidths, [['number', 'auto-td'], ['text', 'auto-th'], ['date', 90]], 'tables.csv 的 type_widths 依型別指定欄寬');
expect(ruleTables.tables('file,display,type_display\n,用時:{M}m,date:{YYYY}/{MM}/{DD}[ {HH}:{mm}]\n').map(rule => [rule.display, rule.typeDisplay]), [[[['用時', '{M}m']], [['date', '{YYYY}/{MM}/{DD}[ {HH}:{mm}]']]]], 'tables.csv 的 display、type_display 以第一個冒號切開，樣板可含冒號');
throws(() => ruleTables.tables('file,display\n,用時\n'), 'tables.csv 的 display 缺少冒號時報錯');
expect(ruleTables.tables('file,display\n,用時:\n')[0].display, [['用時', '']], 'tables.csv 的 display 樣板留空表示顯示原值');
throws(() => ruleTables.tables('file,type_widths\n,number:寬\n'), 'tables.csv 的 type_widths 寫法錯誤時報錯');
expect(ruleTables.tables('file,hidden,widths\n,a\\;b;c\\\\\\d,a\\;b:120\n').map(row => [row.hidden, row.widths]), [[['a;b', 'c\\d'], [['a;b', 120]]]], 'tables.csv 的名稱以 \\; 跳脫分號、\\\\ 跳脫反斜線（檔案中的 \\\\ 先還原成 \\，所以寫成 \\\\\\）');
expect(ruleTables.formats('file,name,columns,condition\n,x,a\\;b;c,\n')[0].columns, ['a;b', 'c'], 'formats.csv 的欄名清單同樣支援跳脫');

const ruleFiles = {
  'top.csv': 'file,name,condition,fg\n,上,,--red\n',
  'bottom.csv': 'file,name,condition,bg\n,下一,,--bg-hover\n,下二,,--bg-active\n',
  'bad.csv': 'file,name\n,x\n',
  'settings.csv': 'path,value\n樣式/寬度,4\n'
};
const ruleLists = { settings: [{ path: 'settings.csv' }], formats: [{ path: 'top.csv' }, { path: 'bad.csv' }, { path: 'bottom.csv' }] };
loadSources(ruleLists, async path => ruleFiles[path], { formats: ruleTables.formats, tables: ruleTables.tables }).then(({ settingsConfig, rules, report }) => {
  expect(settingsConfig, { '樣式/寬度': '4' }, '專案登記的清單不影響總設定');
  expect(rules.formats.map(rule => [rule.name, rule.source]), [['上', 'top.csv'], ['下一', 'bottom.csv'], ['下二', 'bottom.csv']], '規則清單依上方優先串接並記下來源檔');
  expect(rules.tables, null, '清單沒有讀到任何檔時回傳 null，改用內建');
  expect(report.filter(item => item.kind === 'formats').map(item => [item.path, item.ok]), [['bottom.csv', true], ['bad.csv', false], ['top.csv', true]], '規則檔逐檔回報');
  expect(Object.keys(normalizeLists(ruleLists)), ['locales', 'settings', 'hotkeys', 'formats'], '正規化清單時保留專案登記的清單');
  expect(Object.keys(normalizeLists({}, ['settings', 'locales', 'hotkeys', 'tables'])), ['locales', 'settings', 'hotkeys', 'tables'], '專案登記的清單沒有資料時補上空清單');
  expect(Object.keys(normalizeLists({ workspaces: [{ path: 'D:/w' }], tables: [] })), ['locales', 'settings', 'hotkeys', 'tables'], '工作區清單不算設定清單');
  const status = describeSources(report, settingsConfig, { '樣式/寬度': {} }, [], ['formats', 'tables']);
  expect([status.kinds.formats.text, status.kinds.tables.text], ['2 個', '內建'], '專案登記的清單有各自的就近說明');
  assert(status.summary.startsWith('總設定 1 個、語言 內建、快捷鍵 內建、') && status.summary.endsWith('；1 個失敗'), `摘要在內建清單後附上專案登記的清單（得到 ${status.summary}）`);
});
