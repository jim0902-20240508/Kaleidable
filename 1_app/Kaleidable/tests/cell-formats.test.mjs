import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cellFormat, compileFormats, formatClasses, formatStyles, tagFormats } from '../src/cell-format/cell-formats.js';
import { formatRow } from '../src/filter/settings.js';
import { parseFilter } from '../src/filter/rule-text.js';

const columns = [{ name: '名稱', type: 'text' }, { name: '價格', type: 'number' }, { name: '日期', type: 'date' }, { name: '狀態', type: 'text' }];
const row = cells => ({ cells });
const rule = fields => ({ file: '', name: '', columns: [], types: [], condition: '', fg: '', bg: '', ...fields });
const compile = (rules, path = 'D:/notes/複習.csv', ignoreCase = true) => compileFormats(rules, { path, columns, ignoreCase });
const formatsOf = (compiled, cells) => cells.map((_, index) => cellFormat(compiled, row(cells), index));

test('隱含欄位：省略欄名時指目前這一格', () => {
  assert.deepEqual(parseFilter('>= 100', ['價格'], undefined, { implicitColumn: true }), { column: 'cell', operator: 'greater_equal', value: '100' });
  assert.deepEqual(parseFilter('=', ['價格'], undefined, { implicitColumn: true }), { column: 'cell', operator: 'empty', value: '' });
  assert.equal(parseFilter('>= 100', ['價格']), null);
  assert.equal(parseFilter('不存在 = 1', ['價格'], undefined, { implicitColumn: true }), null);
});

test('套用對象：columns 與 types 同時成立，* 或留空表示不限，兩者皆空時套用全部欄', () => {
  const compiled = compile([
    rule({ columns: ['價格'], condition: '>= 100', fg: '--red' }),
    rule({ types: ['date'], condition: '=', bg: '--bg-hover' }),
    rule({ columns: ['*'], condition: '狀態 = 重要', bg: '--yellow' })
  ]);
  assert.deepEqual(formatsOf(compiled, ['a', '150', '', '一般']), [
    { fg: null, bg: null }, { fg: 0, bg: null }, { fg: null, bg: 1 }, { fg: null, bg: null }
  ]);
  assert.deepEqual(formatsOf(compiled, ['a', '50', '2024-01-01', '重要']).map(format => format.bg), [2, 2, 2, 2]);
  const both = compile([rule({ columns: ['價格', '名稱'], types: ['number'], fg: '--red' })]);
  assert.deepEqual(formatsOf(both, ['a', '1', '', 'x']).map(format => format.fg), [null, 0, null, null]);
  const everywhere = compile([rule({ condition: '=', fg: '--gray' })]);
  assert.deepEqual(formatsOf(everywhere, ['', 'x', '', 'y']).map(format => format.fg), [0, null, 0, null]);
});

test('優先：前面的列優先，文字色與底色分開決定', () => {
  const compiled = compile([
    rule({ columns: ['價格'], condition: '>= 100', fg: '--red' }),
    rule({ columns: ['價格'], condition: '>= 10', fg: '--orange', bg: '--bg-hover' }),
    rule({ columns: ['價格'], bg: '--bg-active' })
  ]);
  assert.deepEqual(cellFormat(compiled, row(['', '150', '', '']), 1), { fg: 0, bg: 1 });
  assert.deepEqual(cellFormat(compiled, row(['', '50', '', '']), 1), { fg: 1, bg: 1 });
  assert.deepEqual(cellFormat(compiled, row(['', '5', '', '']), 1), { fg: null, bg: 2 });
});

test('條件可用 AND、OR 組合並混用隱含欄位', () => {
  const compiled = compile([rule({ columns: ['價格'], condition: '>= 100 AND 狀態 = 待複習 OR 狀態 = 重要', fg: '--red' })]);
  const fgOf = cells => cellFormat(compiled, row(cells), 1).fg;
  assert.deepEqual([fgOf(['', '150', '', '待複習']), fgOf(['', '150', '', '完成']), fgOf(['', '1', '', '重要'])], [0, null, 0]);
});

test('file 比對檔名（不含副檔名），大小寫依設定；沒填顏色或條件無效的規則略過', () => {
  const rules = [rule({ file: '複習', fg: '--red' }), rule({ file: 'Other', fg: '--blue' }), rule({ condition: '不存在 = 1', fg: '--green' }), rule({ condition: '' })];
  assert.deepEqual(compile(rules).map(item => item.index), [0]);
  assert.deepEqual(compile(rules, 'D:/x/OTHER.csv').map(item => item.index), [1]);
  assert.deepEqual(compile(rules, 'D:/x/OTHER.csv', false).map(item => item.index), []);
});

test('輸出 class 與樣式只用變數名稱', () => {
  assert.deepEqual(formatClasses({ fg: 0, bg: 2 }), ['format-fg-0', 'format-bg-2']);
  assert.deepEqual(formatClasses({ fg: null, bg: null }), []);
  const css = formatStyles([rule({ fg: '--red' }), rule({}), rule({ bg: '--bg-hover' })]);
  assert.match(css, /\.format-fg-0 \.cell-text, \.format-preview\.format-fg-0 \{ color: var\(--red\); \}/);
  assert.match(css, /\.data-table \.format-bg-2, \.format-preview\.format-bg-2 \{ background: var\(--bg-hover\); \}/);
  assert.doesNotMatch(css, /format-(fg|bg)-1/);
});

const colors = (...items) => items.map(([tag, color]) => ({ tag, color }));

test('標籤格式：規則由上到下、項目由左到右取第一個符合的，文字色與底色分開，條件比對實際儲存格', () => {
  const tagColumns = [{ name: '狀態', type: 'multiselect' }, { name: '重要', type: 'text' }];
  const compiled = compileFormats([
    rule({ columns: ['狀態'], condition: '重要 = 是', tagBg: colors(['ABC', '--red']) }),
    rule({ columns: ['狀態'], tagBg: colors(['abc', '--yellow'], ['時間:早上', '#222'], ['', '--bg-hover']), tagFg: colors(['完成', '--bg-page']) })
  ], { path: 'a.csv', columns: tagColumns, ignoreCase: true });
  const formats = cells => ['abc', '時間:早上', '完成'].map(tag => tagFormats.match(compiled, row(cells), 0, tag));
  assert.deepEqual(formats(['abc;時間:早上;完成', '']), [{ fg: null, bg: '1-0' }, { fg: null, bg: '1-1' }, { fg: '1-0', bg: '1-2' }]);
  assert.equal(formats(['abc', '是'])[0].bg, '0-0');
  assert.deepEqual(tagFormats.match(compiled, row(['abc', '']), 1, 'abc'), { fg: null, bg: null });
  assert.deepEqual(cellFormat(compiled, row(['abc', '是']), 0), { fg: null, bg: null });
  assert.deepEqual(tagFormats.classes({ fg: '1-0', bg: '0-2' }), ['format-tag-fg-1-0', 'format-tag-bg-0-2']);
});

test('標籤樣式每個項目一個 class，寫回設定檔時還原成清單', () => {
  const css = formatStyles([rule({ tagBg: colors(['a', '#123'], ['', '--red']) })]);
  assert.match(css, /\.data-table \.global-card\.format-tag-bg-0-0, [^{]+\{ background: #123; \}/);
  assert.match(css, /\.data-table \.global-card\.format-tag-bg-0-1, [^{]+\{ background: var\(--red\); \}/);
  assert.deepEqual(formatRow(rule({ tagFg: [], tagBg: colors(['時間:早上', '#123'], ['', '--red']) })).slice(7, 9), ['', '時間:早上:#123;--red']);
});

test('標籤顏色建議：冒號前列標籤與顏色，冒號後只列顏色，略過已寫的標籤', () => {
  const choices = [{ name: '--red', label: '紅' }, { name: '--green', label: '綠' }];
  const labels = text => tagFormats.suggest(text, ['完成', '待複習'], choices).items.map(item => item.insert);
  assert.deepEqual(labels(''), ['完成:', '待複習:', '--red', '--green']);
  assert.deepEqual(labels('完成:--red;'), ['待複習:', '--red', '--green']);
  assert.deepEqual(tagFormats.suggest('完成:綠', ['完成'], choices), { start: 3, items: [{ kind: 'color', label: '綠 --green', insert: '--green' }] });
});

test('內建 formats.csv 的規則都能編譯', () => {
  const [header, ...lines] = readFileSync(new URL('../src/config/formats.csv', import.meta.url), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  const names = header.split(',');
  assert.deepEqual(names.slice(0, 7), ['file', 'name', 'columns', 'types', 'condition', 'fg', 'bg']);
  const rules = lines.map(line => {
    const record = Object.fromEntries(line.split(',').map((cell, index) => [names[index], cell]));
    return rule({ ...record, columns: record.columns ? record.columns.split(';') : [], types: record.types ? record.types.split(';') : [], fg: record.fg || '--red' });
  });
  assert.equal(compile(rules).length, rules.length);
});
