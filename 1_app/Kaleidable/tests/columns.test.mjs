import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_COLUMN_WIDTH, columnWidth } from '../src/table/columns.js';

test('依內容的欄寬：文字寬加內距與框線，介於最小寬度與上限之間', () => {
  assert.equal(columnWidth.content(100), 117);
  assert.equal(columnWidth.content(500, { max: 300 }), 300);
  assert.equal(columnWidth.content(2), MIN_COLUMN_WIDTH);
  assert.equal(columnWidth.content(500, { max: 10 }), MIN_COLUMN_WIDTH);
});
