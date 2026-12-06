import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editTextLines } from '../src/outline/outline-csv.js';
import { lineEditChanges } from '../src/outline/outline-markdown.js';

const edit = (start, end, ...lines) => ({ start, end, lines });

function applyChanges(text, changes) {
  let result = '';
  let position = 0;
  changes.forEach(({ from, to, insert }) => {
    assert.ok(from >= position && to >= from && to <= text.length, JSON.stringify(changes));
    result += text.slice(position, from) + insert;
    position = to;
  });
  return result + text.slice(position);
}

function expected(text, edits) {
  const finalNewline = text.endsWith('\n');
  const lines = (finalNewline ? text.slice(0, -1) : text).split('\n');
  [...edits].sort((a, b) => a.start - b.start || a.end - b.end).reverse().forEach(({ start, end, lines: next }) => lines.splice(start, end - start, ...next));
  return lines.join('\n') + (finalNewline ? '\n' : '');
}

function check(text, edits) {
  assert.equal(applyChanges(text, lineEditChanges(text, edits)), expected(text, edits), JSON.stringify({ text, edits }));
}

test('開頭、中間與結尾的取代、插入、刪除，有無結尾換行都正確', () => {
  for (const text of ['a\nb\nc', 'a\nb\nc\n']) {
    for (let start = 0; start <= 3; start++) {
      for (let end = start; end <= 3; end++) {
        for (const lines of [[], [''], ['x'], ['x', 'y'], ['a', 'x']]) check(text, [edit(start, end, ...lines)]);
      }
    }
  }
});

test('沒有結尾換行時，結果與 editTextLines 一致', () => {
  const text = '# a\n內容\n# b\n# c';
  const edits = [edit(0, 1, '# 改'), edit(2, 3), edit(4, 4, '# d', '內容')];
  assert.equal(applyChanges(text, lineEditChanges(text, edits)), editTextLines(text, edits));
});

test('空檔、只有換行與多個結尾換行', () => {
  for (const text of ['', '\n', '\n\n', 'a\n\n\n']) {
    const count = expected(text, []).replace(/\n$/, '').split('\n').length;
    check(text, [edit(count, count, 'x')]);
    check(text, [edit(0, 0, 'x')]);
    check(text, [edit(0, count)]);
  }
});

test('多處與相鄰的修改不重疊，順序不影響結果', () => {
  const text = 'a\nb\nc\nd\n';
  check(text, [edit(0, 1), edit(1, 2), edit(2, 4)]);
  check(text, [edit(3, 4), edit(0, 1, 'x', 'y')]);
  check(text, [edit(2, 4), edit(4, 4, 'z')]);
  check(text, [edit(1, 1, 'x'), edit(1, 2, 'y'), edit(2, 2, 'z')]);
});

test('隨機修改的結果都與逐行套用相同', () => {
  let seed = 7;
  const random = (limit) => {
    seed = (seed * 48271) % 2147483647;
    return seed % limit;
  };
  for (let round = 0; round < 3000; round++) {
    const lines = Array.from({ length: 1 + random(6) }, () => ['', 'a', 'b', '# c'][random(4)]);
    const edits = [];
    let position = 0;
    while (position <= lines.length && edits.length < 3) {
      const start = position + random(lines.length - position + 1);
      const end = start + random(lines.length - start + 1);
      edits.push(edit(start, end, ...Array.from({ length: random(3) }, () => ['', 'a', 'x'][random(3)])));
      position = end + (end === start ? 1 : 0);
    }
    const needsNewline = lines[lines.length - 1] === '';
    check(lines.join('\n') + (needsNewline || random(2) ? '\n' : ''), edits);
  }
});

test('只修改有改變的行，沒有改變時不產生修改', () => {
  assert.deepEqual(lineEditChanges('a\nb\nc\n', [edit(0, 3, 'a', 'x', 'c')]), [{ from: 2, to: 3, insert: 'x' }]);
  assert.deepEqual(lineEditChanges('a\nb\n', [edit(0, 2, 'a', 'b')]), []);
});

test('超出範圍或重疊的修改會拋出錯誤', () => {
  assert.throws(() => lineEditChanges('a\n', [edit(0, 2)]), /invalid line edit/);
  assert.throws(() => lineEditChanges('a\nb\nc', [edit(0, 2), edit(1, 3)]), /invalid line edit/);
});
