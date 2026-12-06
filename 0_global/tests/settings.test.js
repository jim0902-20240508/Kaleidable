import { readFileSync } from 'node:fs';
import { mergeValue, parseDeclarations, parseSettings, settingValues, setDeclaration } from '../src/config/csv.js';
import { GLOBAL_SETTINGS, applySettings, compileDefaults, convertConstant, mergeSettings, resolveUserConfig } from '../src/config/settings.js';

const assert = (condition, message) => {
  if (!condition) {
    console.log('FAIL', message);
    process.exitCode = 1;
  } else {
    console.log('ok', message);
  }
};
const expect = (actual, expected, message) => {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  if (!same) console.log('  actual  ', JSON.stringify(actual), '\n  expected', JSON.stringify(expected));
  assert(same, message);
};
const throws = (run, pattern, message) => {
  try {
    run();
    assert(false, message);
  } catch (error) {
    assert(pattern.test(error.message), `${message}（${error.message}）`);
  }
};

const header = 'path:category,value,type:select[text|number|toggle|color],unit,description:longtext\n';
const rows = parseSettings(`﻿${header}樣式/寬度,--width: 50,,vw,"寬度, 單位 vw"\n名稱含\\/斜線/鍵,slashKey: 1,toggle,,\n`);
expect(rows[0], { path: '樣式/寬度', value: '--width: 50', type: '', unit: 'vw', description: '寬度, 單位 vw' }, '標題格的型別註解不影響欄名，引號內的逗號保留');
expect(rows[1].path, '名稱含\\/斜線/鍵', '路徑中的 \\/ 保留為名稱的一部分');
expect(parseSettings('path,value\n 樣式 / 寬度 ,3\n'), [{ path: '樣式/寬度', value: '3' }], '使用者檔案只需 path、value 兩欄，路徑分段去除空白');
throws(() => parseSettings('path,value\na,1\na,2\n'), /duplicate a/, '路徑重複時報錯');
throws(() => parseSettings('path,value,type\na,1,bool\n'), /unknown type bool/, '型別不在清單內時報錯');
throws(() => parseSettings('value\n1\n'), /missing column path/, '缺少 path 欄時報錯');

expect([convertConstant('200'), convertConstant('1.5'), convertConstant('csv;md'), convertConstant(''), convertConstant('1', 'toggle'), convertConstant('0', 'toggle'), convertConstant('7', 'text')], [200, 1.5, 'csv;md', '', true, false, '7'], '未指定型別時，數字字串轉成數字，其他維持文字');
expect([convertConstant('true'), convertConstant('FALSE'), convertConstant('true', 'text'), convertConstant('truely')], [true, false, 'true', 'truely'], '未指定型別時，true、false 轉成布林');

expect(parseDeclarations('--a: 1; --b, bee: csv;md; --empty:'), [['--a', '1'], ['--b', 'csv;md'], ['bee', 'csv;md'], ['--empty', '']], '宣告以分號分隔，值內的分號保留，逗號分隔的名稱共用值');
expect([parseDeclarations('csv;md'), parseDeclarations('D:/note'), parseDeclarations('https://a.b')], [[], [], []], '不是宣告的值回傳空陣列');
expect([mergeValue('--a: 1; --b: 2', '--b: 3'), mergeValue('--a: 1', ''), setDeclaration('--a: 1', 'x', '0')], ['--a: 1; --b: 3', '--a: 1', '--a: 1; x: 0'], '依名稱逐項覆寫與修改');

const merged = mergeSettings(
  parseSettings('path,value,unit,description\na,--a: 1,px,說明\nb,--b: 2,,\n'),
  parseSettings('path,value\na,--a: 5\nc,9\n')
);
expect(merged, [{ path: 'a', value: '--a: 5', unit: 'px', description: '說明' }, { path: 'b', value: '--b: 2', unit: '', description: '' }, { path: 'c', value: '9' }], '依 path 覆寫值並保留原本的註解，新路徑排在最後');
expect(mergeSettings(parseSettings('path,value,description\na,1,舊\n'), parseSettings('path,value,description\na,,新\n')),[{ path: 'a', value: '1', description: '新' }], '專案列的值留空時沿用原本的值，只覆寫說明');

const compiled = compileDefaults(parseSettings('path,value,type,unit\n寬,--width: 50,,vw\n層級,--level-1: red; --level-2: blue,,\n欄數,"--columns, columns: 2",number,\n說明,x,,\n空,--none:,,\n'));
expect(compiled.declarations, '--width:50vw;--level-1:red;--level-2:blue;--columns:2', '預設值編譯成 CSS 宣告，空值不輸出變數');
expect([compiled.constants, Object.keys(compiled.keys)], [{ columns: 2 }, ['寬', '層級', '欄數', '空']], '沒有宣告的列不列入鍵名');

const resolved = resolveUserConfig(compiled, { 寬: '--width: 60', 層級: '--level-2: green; --other: x', 欄數: '--columns, columns: 3', 不存在: '--a: 1' });
expect(resolved, { constants: { columns: 3 }, cssVars: { '--width': '60vw', '--level-2': 'green', '--columns': '3' } }, '使用者的值只輸出覆寫到的名稱');
expect(resolveUserConfig(compiled, { 寬: ' ', 欄數: '' }), { constants: { columns: 2 }, cssVars: {} }, '使用者的值留空時沿用預設');

const globalRows = parseSettings(readFileSync('src/config/settings.csv', 'utf8'));
expect(GLOBAL_SETTINGS.length, globalRows.length, '內建總設定檔格式正確');
const globalCompiled = compileDefaults(GLOBAL_SETTINGS);
expect([globalCompiled.cssVars['--hierarchy-color-9'], globalCompiled.cssVars['--radius'], globalCompiled.constants.showDelay, globalCompiled.constants.onlyTruncated], ['var(--lightorange)', '6px', 200, false], '內建設定的清單、單位與常數型別正確');

const style = new Map();
const target = { dataset: {}, style: { setProperty: (name, value) => style.set(name, value), removeProperty: name => style.delete(name) } };
const applied = applySettings({ defaultSettings: 'path,value\n樣式/邊距,"--pad, padConst: 4"\n', userValues: settingValues(parseSettings('path,value\n樣式/邊距,"--pad, padConst: 8"\n')), target });
expect([style.get('--pad'), style.get('--red'), applied.constants.padConst, applied.values['樣式/邊距']], ['8', '#ff6666', 8, '--pad: 8; padConst: 8'], '套用設定時寫入全部變數，使用者的值優先');
applySettings({});
