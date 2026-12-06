import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeLineBreaks, formatCsv } from '@global/config/csv.js';
import { formatHtmlTable, parseTsv } from '../src/range/table-text.js';
import { selectionData } from '../src/range/clipboard-data.js';

test('CSV 與 csv 檔寫法相同：換行寫成 \\n，含逗號或引號的格子加引號', () => {
  assert.equal(formatCsv([['a', 'b,c'], ['第一行\n第二行', '含"引號"']]), 'a,"b,c"\r\n第一行\\n第二行,"含""引號"""');
});

test('換行編碼與後端 encode_line_breaks 一致', () => {
  assert.equal(encodeLineBreaks('a\r\nb'), 'a\\nb');
  assert.equal(encodeLineBreaks('C:\\new'), 'C:\\\\new');
  assert.equal(encodeLineBreaks('x\\y'), 'x\\y');
});

test('HTML 表格跳脫特殊字元，換行轉成 <br>', () => {
  assert.equal(formatHtmlTable([['<b>&', '一\n二']]), '<table><tr><td>&lt;b&gt;&amp;</td><td>一<br>二</td></tr></table>');
});

test('解析 TSV 時還原引號內的換行與 Tab，忽略結尾換行', () => {
  assert.deepEqual(parseTsv('a\t"b\tc"\n"第一行\n第二行"\t"含""引號"""\r\n'), [['a', 'b\tc'], ['第一行\n第二行', '含"引號"']]);
});

test('試算表複製的一般文字', () => {
  assert.deepEqual(parseTsv('甲\t乙\r\n丙\t\r\n'), [['甲', '乙'], ['丙', '']]);
  assert.deepEqual(parseTsv(''), []);
  assert.deepEqual(parseTsv('x"y'), [['x"y']]);
});

test('selectionData 輸出涵蓋全部選取的矩形，未選的格子留空', () => {
  const cells = [{ r: 1, c: 2 }, { r: 2, c: 1 }];
  const copied = selectionData(cells, ({ r, c }) => `${r}${c}`);
  assert.deepEqual(copied.matrix, [['', '12'], ['21', '']]);
  assert.equal(copied.plain, ',12\r\n21,');
  assert.equal(copied.rows, 2);
  assert.equal(copied.left, 1);
  assert.equal(selectionData([], () => ''), null);
});
