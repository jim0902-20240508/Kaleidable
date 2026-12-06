import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initTypeChecks, isValidValue } from '../src/schema/check.js';
import { parseTypeChecks } from '../src/schema/type-rules.js';

const builtin = readFileSync(new URL('../src/config/type-checks.csv', import.meta.url), 'utf8');

test('內建規則檢查數字、日期、網址、勾選', () => {
  initTypeChecks(parseTypeChecks(builtin));
  assert.equal(isValidValue('number', 'abc'), false);
  assert.equal(isValidValue('number', '3.5'), true);
  assert.equal(isValidValue('date', '不是日期'), false);
  assert.equal(isValidValue('date', '2026-12-05'), true);
  assert.equal(isValidValue('url', 'example.com'), false);
  assert.equal(isValidValue('url', 'https://example.com'), true);
  assert.equal(isValidValue('checkbox', 'maybe'), false);
  assert.equal(isValidValue('checkbox', 'False'), true);
});

test('空值與沒有規則的型別不檢查', () => {
  initTypeChecks(parseTypeChecks(builtin));
  assert.equal(isValidValue('number', '  '), true);
  assert.equal(isValidValue('text', '$x$\n| a |'), true);
  assert.equal(isValidValue('longtext', '<table></table>'), true);
});

test('相同型別與檢查以最前面為準，停用的排略過', () => {
  initTypeChecks(parseTypeChecks('type,check,value,enabled\nselect,values,x,0\nselect,values,a,\nselect,values,b,\n'));
  assert.equal(isValidValue('select', 'a'), true);
  assert.equal(isValidValue('select', 'b'), false);
});

test('無法使用的規則指出行號', () => {
  assert.throws(() => parseTypeChecks('type,check,value,enabled\ntext,parse,,\n'), /line 2/);
});
