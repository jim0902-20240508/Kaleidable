import { createOutline } from '../src/outline/state.js';
import { createOutlineEditing, flattenVisible, matchSourceHeading } from '../src/headings/editing.js';
import { applyEditsToText } from '../src/headings/rewrite.js';
import { outlineActions } from '../src/outline/panel.js';
import { handleTreeEditKey } from '../src/list/tree.js';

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
const md = (...lines) => `${lines.join('\n')}\n`;

function setup(text, fileName = 'note.md') {
  const outline = createOutline();
  outline.setSource(text, fileName);
  const messages = [];
  const copied = [];
  const editing = createOutlineEditing(outline, { notify: (message) => messages.push(message), writeClipboard: async (value) => copied.push(value) });
  const state = { text };
  const io = {
    getSourceText: async () => ({ text: state.text, fileName }),
    onApplyEdits: async (edits, sourceText) => {
      state.text = applyEditsToText(sourceText, edits);
      outline.setSource(state.text, fileName);
      return true;
    }
  };
  return { outline, editing, io, state, messages, copied };
}

const DOC = md('# A', 'a', '', '## A1', 'a1', '', '# B', 'b', '', '# C', 'c');

async function run() {
  const { outline, editing, io, state, messages, copied } = setup(DOC);
  expect(editing.rows.value.map(node => node.heading.text), ['A', 'A1', 'B', 'C'], '可見清單依樹的順序展開');
  outline.toggleNode(outline.visibleTree.value[0]);
  expect(editing.rows.value.map(node => node.heading.text), ['A', 'B', 'C'], '收合的節點不列入可見清單');
  outline.toggleNode(outline.visibleTree.value[0]);

  editing.selection.click(1);
  editing.selection.click(3, { shift: true });
  expect(editing.selectedKeys.value, [1, 2, 3], 'Shift 依可見清單批量選取');
  expect(editing.can.value, { count: 3, rename: false, copy: true, cut: true, paste: false, duplicate: true, delete: true, drag: true }, '多選 Markdown 標題可複製、剪下、複製一份、刪除與拖曳，不能重新命名');

  editing.selection.click(3, {}, { keep: false });
  await editing.move(io, 0, 'before');
  expect(state.text, md('# C', 'c', '', '# A', 'a', '', '## A1', 'a1', '', '# B', 'b'), '拖曳到目標之前改寫原文');
  expect(editing.selectedKeys.value, [], '操作完成後清除選取');

  editing.selection.click(0, {}, { keep: false });
  editing.startRename();
  expect(editing.renaming.value, 0, 'F2 進入重新命名');
  await editing.rename(io, 0, '丙');
  expect([state.text.split('\n')[0], editing.renaming.value], ['# 丙', null], '重新命名只改標題文字');
  await editing.rename(io, 0, '  ');
  expect(messages.pop(), '標題名稱不能空白或換行', '空白名稱以提示說明');

  editing.selection.click(1, {}, { keep: false });
  await editing.copy(io);
  expect([copied.pop(), editing.clipboard.value.lines], ['# A\na\n\n## A1\na1', ['# A', 'a', '', '## A1', 'a1']], '複製章節寫入系統剪貼簿並保留內部剪貼簿');
  expect(messages.pop(), '已複製 1 個章節', '複製後提示章節數');

  editing.selection.click(3, {}, { keep: false });
  await editing.paste(io);
  expect(state.text, md('# 丙', 'c', '', '# A', 'a', '', '## A1', 'a1', '', '# B', 'b', '', '# A', 'a', '', '## A1', 'a1'), '貼上在選取章節之後');

  editing.selection.click(3, {}, { keep: false });
  await editing.cut(io);
  expect([state.text, editing.clipboard.value.lines], [md('# 丙', 'c', '', '# A', 'a', '', '## A1', 'a1', '', '# A', 'a', '', '## A1', 'a1'), ['# B', 'b']], '剪下移除章節並放進內部剪貼簿');

  editing.selection.click(0, {}, { keep: false });
  await editing.duplicate(io);
  expect(state.text.split('\n').slice(0, 5), ['# 丙', 'c', '', '# 丙', 'c'], '複製一份插在原章節之後');

  editing.selection.click(1, {}, { keep: false });
  editing.selection.click(2, { ctrl: true });
  const beforeDelete = state.text;
  await editing.delete(io);
  expect([beforeDelete.split('\n').length - state.text.split('\n').length, messages.pop()], [9, '已刪除 2 個章節'], '刪除選取的章節（連同子章節共 9 行）並提示');
  await editing.number(io);
  expect(state.text.split('\n')[0], '# 1 丙', '編號經由同一個寫入流程');
  await editing.number(io);
  expect(messages.pop(), '標題編號已是最新', '編號沒有變化時只提示');

  editing.selection.click(0, {}, { keep: false });
  editing.selection.click(1, { ctrl: true });
  await editing.move(io, 1, 'after');
  expect(messages.pop(), '不能把章節移進自己或其子章節', '目標在選取範圍內時以提示說明');
}

async function runComments() {
  const { editing, io, state, messages } = setup('// # A\nx();\n// ## B\n', 'code.js');
  editing.selection.click(0);
  expect(editing.can.value, { count: 1, rename: true, copy: false, cut: false, paste: false, duplicate: false, delete: false, drag: false }, '註解標題只能重新命名，不能複製、剪下、貼上、複製一份、刪除或拖曳');
  await editing.move(io, 1, 'after');
  expect(messages.pop(), '註解內的標題不能拖曳', '拖曳註解標題時以提示說明');
  await editing.rename(io, 0, '新');
  expect(state.text, '// # 新\nx();\n// ## B\n', '註解標題可重新命名');
}

async function runPlatformGuards() {
  const outline = createOutline();
  outline.setSource(DOC, 'a.md');
  const messages = [];
  const editing = createOutlineEditing(outline, { notify: (message) => messages.push(message) });
  await editing.number(null);
  expect(messages.pop(), '此來源不支援寫入', '平台沒有提供寫入時以提示說明');

  const changed = { getSourceText: async () => ({ text: md('# 別的'), fileName: 'a.md' }), onApplyEdits: async () => true };
  editing.selection.click(2);
  await editing.duplicate(changed);
  expect(messages.pop(), '檔案已變更，請重試', '原文找不到對應標題時視為檔案已變更');

  const cancelled = { getSourceText: async () => null, onApplyEdits: async () => assert(false, '取消時不應寫入') };
  assert((await editing.duplicate(cancelled)) === false, 'getSourceText 回傳 null 時取消操作');
}

expect(matchSourceHeading({ line: 3, level: 2 }, [{ line: 1, level: 1 }, { line: 3, level: 2, column: 0 }]), 1, '沒有欄位的標題以行號與層級對應原文標題');
expect(matchSourceHeading({ line: 1, level: 1, column: 12 }, [{ line: 1, level: 1, column: 3 }, { line: 1, level: 1, column: 12 }]), 1, '同一行有兩個標題時以欄位區分');
expect(flattenVisible([{ index: 0, children: [{ index: 1, children: [] }] }], () => true).map(node => node.index), [0], 'flattenVisible 不展開收合的節點');

const calls = [];
const fakeEditing = new Proxy({ selection: { clear: () => calls.push('clear') } }, { get: (target, name) => target[name] ?? ((...args) => calls.push([name, ...args])) });
const actions = outlineActions(fakeEditing, 'IO');
handleTreeEditKey({ ctrlKey: true, code: 'KeyD', key: 'd', target: {}, preventDefault() {}, stopPropagation() {} }, actions);
handleTreeEditKey({ ctrlKey: true, code: 'KeyV', key: 'v', target: {}, preventDefault() {}, stopPropagation() {} }, actions);
handleTreeEditKey({ key: 'Delete', target: {}, preventDefault() {}, stopPropagation() {} }, actions);
expect(calls, [['duplicate', 'IO'], ['paste', 'IO'], ['delete', 'IO']], '大綱熱鍵（含 Del 刪除）把平台的寫入介面帶給操作');

run().then(runComments).then(runPlatformGuards).catch(error => assert(false, error.stack));

async function runCopyFailure() {
  const outline = createOutline();
  outline.setSource('# A\na\n', 'a.md');
  const messages = [];
  const editing = createOutlineEditing(outline, { notify: (message) => messages.push(message), writeClipboard: async () => false });
  editing.selection.click(0);
  const copied = await editing.copy({ getSourceText: async () => ({ text: '# A\na\n', fileName: 'a.md' }), onApplyEdits: async () => true });
  expect([copied, messages.pop(), editing.clipboard.value.lines], [false, '複製失敗', ['# A', 'a']], '系統剪貼簿寫入失敗時提示複製失敗，內部剪貼簿仍可貼上');
}

runCopyFailure().catch(error => assert(false, error.stack));
