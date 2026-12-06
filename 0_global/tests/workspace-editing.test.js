import { createWorkspaceTree, parentPath, remapPath } from '../src/workspace/state.js';
import { createWorkspaceEditing, failureMessage, movedPaths, topLevelPaths } from '../src/files/editing.js';
import { handleTreeEditKey as handleEditKey } from '../src/list/tree.js';
import { editMenuItems } from '../src/popup/edit-menu.js';
import { clipboardAction } from '../src/config/hotkeys.js';
import { configureTree } from '../src/list/tree.js';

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
const createStorage = () => {
  const data = {};
  return { getItem: key => data[key] ?? null, setItem: (key, value) => { data[key] = value; } };
};

expect([parentPath('D:\\work\\a.md'), parentPath('D:\\a.md'), parentPath('D:\\'), parentPath('/home/x/'), parentPath('/x')], ['D:\\work', 'D:\\', '', '/home', '/'], 'parentPath 取上層資料夾，磁碟根目錄保留斜線');
const mapping = { 'D:\\work\\src': 'D:\\work\\lib' };
expect([remapPath('D:\\work\\src', mapping), remapPath('d:\\WORK\\src\\a.js', mapping), remapPath('D:\\work\\srcx', mapping)], ['D:\\work\\lib', 'D:\\work\\lib\\a.js', 'D:\\work\\srcx'], 'remapPath 改寫本身與子孫路徑，不影響名稱相近的資料夾');
expect(topLevelPaths(['D:\\w\\a', 'D:\\w\\a\\b.md', 'D:\\w\\c']), ['D:\\w\\a', 'D:\\w\\c'], '同時選取資料夾與其子孫時只處理最上層');
expect(movedPaths([{ from: 'a', to: 'b', ok: true }, { from: 'c', to: 'c', ok: true }, { from: 'd', to: 'e', ok: false }]), { a: 'b' }, 'movedPaths 只收成功且路徑改變的項目');
expect([failureMessage({ from: 'D:\\w\\a', to: 'D:\\w\\b', detail: 'exists' }), failureMessage({ from: 'x', detail: 'into_self' }), failureMessage({ from: 'x', detail: 'disk full' })],
  ['已有同名項目：b', '不能把資料夾放進自己或其子資料夾', '操作失敗：disk full'], '失敗原因轉成語言檔文字');

const ROOT = 'D:\\work';
const SRC = 'D:\\work\\src';
const A = 'D:\\work\\a.md';
const B = 'D:\\work\\src\\b.js';

function createFakeApi() {
  const files = {
    [ROOT]: [{ name: 'src', path: SRC, isDir: true }, { name: 'a.md', path: A, isDir: false }],
    [SRC]: [{ name: 'b.js', path: B, isDir: false }]
  };
  const calls = [];
  const ok = (from, to) => ({ from, to, ok: true, detail: '' });
  return {
    files,
    calls,
    list: async (path) => files[path] || [],
    rename: async (path, name) => {
      calls.push(['rename', path, name]);
      return [name === 'src' ? { from: path, to: `${ROOT}\\src`, ok: false, detail: 'exists' } : ok(path, `${parentPath(path)}\\${name}`)];
    },
    copy: async (paths, dest) => {
      calls.push(['copy', paths, dest]);
      return paths.map(path => ok(path, `${dest}\\copy`));
    },
    move: async (paths, dest) => {
      calls.push(['move', paths, dest]);
      return paths.map(path => ok(path, `${dest}\\${path.split('\\').pop()}`));
    },
    duplicate: async (paths) => {
      calls.push(['duplicate', paths]);
      return paths.map(path => ok(path, `${path} (2)`));
    },
    delete: async (paths) => {
      calls.push(['delete', paths]);
      return paths.map(path => ({ from: path, to: '', ok: true, detail: '' }));
    }
  };
}

async function testEditing() {
  configureTree({ workspaceCounts: false });
  const api = createFakeApi();
  const workspace = createWorkspaceTree({ api, storageKey: 'edit', storage: createStorage(), sessionStore: createStorage() });
  const changes = [];
  const messages = [];
  const editing = createWorkspaceEditing(workspace, { api, onPathsChanged: map => changes.push(map), notify: text => messages.push(text) });
  await workspace.setWorkspaces([{ path: ROOT, enabled: true }]);
  await workspace.toggle(SRC);

  expect(editing.can.value, { count: 0, create: true, openDefault: false, rename: false, copy: false, copyPath: false, cut: false, paste: true, duplicate: false, delete: false }, '沒有選取時只能新增與貼上（目標為第一個工作區）');

  editing.selection.click(ROOT);
  expect([editing.can.value.rename, editing.can.value.cut, editing.can.value.copy], [false, false, true], '工作區根目錄不能重新命名、剪下，但可以複製');

  editing.selection.click(SRC, {}, { keep: false });
  editing.selection.click(A, { shift: true });
  expect(editing.selectedPaths.value, [SRC, B, A], 'Shift 依可見清單批量選取');

  editing.selectAll();
  expect(editing.selectedPaths.value, [ROOT, SRC, B, A], 'Ctrl+A 選取全部可見項目');

  editing.selection.click(B, {}, { keep: false });
  expect([editing.pasteTarget.value, editing.can.value.paste], [SRC, true], '有貼上目標時即可貼上');
  await editing.paste();
  expect([messages.pop(), api.calls.length], ['剪貼簿沒有可貼上的檔案', 0], '剪貼簿沒有檔案時提示');
  editing.copy();
  expect([editing.clipboard.value, editing.can.value.paste, editing.pasteTarget.value], [{ mode: 'copy', paths: [B] }, true, SRC], '複製後可貼上，選取檔案時貼到其所在資料夾');

  editing.selection.click(SRC, {}, { keep: false });
  await editing.paste();
  expect(api.calls.pop(), ['copy', [B], SRC], '貼上複製的項目呼叫 copy，目標為選取的資料夾');
  expect([changes.length, editing.clipboard.value?.mode], [0, 'copy'], '複製不回報路徑變更，剪貼簿保留可重複貼上');

  editing.selection.click(A, {}, { keep: false });
  editing.cut();
  assert(editing.isCut(A) && !editing.isCut(B), '剪下的項目標記為半透明');
  editing.selection.click(SRC, {}, { keep: false });
  await editing.paste();
  expect(api.calls.pop(), ['move', [A], SRC], '貼上剪下的項目呼叫 move');
  expect([changes.pop(), editing.clipboard.value], [{ [A]: `${SRC}\\a.md` }, null], '移動後回報 onPathsChanged 對照表並清空剪貼簿');
  expect(editing.selectedPaths.value.length <= 1, true, '操作完成後改選結果項目');

  editing.selection.click(SRC, {}, { keep: false });
  editing.startRename();
  expect(editing.renaming.value, SRC, 'F2 對單一選取項目進入重新命名');
  await editing.rename(SRC, 'lib');
  expect([api.calls.pop(), changes.pop(), editing.renaming.value], [['rename', SRC, 'lib'], { [SRC]: `${ROOT}\\lib` }, null], '重新命名呼叫 rename 並回報路徑變更');
  assert(workspace.isExpanded(`${ROOT}\\lib`), '改名的資料夾保持展開');

  const before = api.calls.length;
  await editing.rename(A, ' a.md ');
  expect(api.calls.length, before, '名稱沒變時不呼叫後端');

  await editing.rename(A, 'src');
  expect(messages.pop(), '已有同名項目：src', '同名衝突時以提示訊息說明');

  editing.selection.replace([ROOT, A]);
  await editing.duplicate();
  expect(api.calls.pop(), ['duplicate', [A]], '複製一份略過工作區根目錄');

  editing.selection.replace([A]);
  editing.copy();
  editing.selection.replace([ROOT, A]);
  await editing.delete();
  expect([api.calls.pop(), messages.pop(), editing.selectedPaths.value, editing.clipboard.value], [['delete', [A]], '已移到資源回收筒：1 項', [], null], '刪除略過工作區根目錄、清除選取，並移除剪貼簿中已刪除的項目');
}

expect([clipboardAction({ ctrlKey: true, code: 'KeyC' }), clipboardAction({ metaKey: true, key: 'x' }), clipboardAction({ ctrlKey: true, shiftKey: true, code: 'KeyV' }), clipboardAction({ code: 'KeyC' })], ['copy', 'cut', null, null], 'Ctrl+C／X／V 為固定按鍵，加 Shift 或沒有 Ctrl 不算');

const invoked = [];
const fakeEditing = new Proxy({ selection: { clear: () => invoked.push('clear') } }, { get: (target, name) => target[name] ?? (() => invoked.push(name)) });
const keyEvent = (props) => ({ preventDefault() {}, stopPropagation() {}, target: { tagName: 'DIV' }, ...props });
[{ key: 'F2' }, { ctrlKey: true, key: 'd', code: 'KeyD' }, { ctrlKey: true, key: 'a', code: 'KeyA' }, { ctrlKey: true, code: 'KeyV' }, { key: 'Delete' }, { key: 'Escape' }].forEach(props => handleEditKey(keyEvent(props), fakeEditing));
expect(invoked, ['startRename', 'duplicate', 'selectAll', 'paste', 'delete', 'clear'], '編輯模式熱鍵：F2、Ctrl+D、Ctrl+A、Ctrl+V、Del、Esc');
expect(handleEditKey(keyEvent({ key: 'F2', target: { tagName: 'INPUT' } }), fakeEditing), false, '在輸入框內不攔截');

const menuEditing = { can: { value: { count: 3, rename: true, copy: true, cut: false, paste: false, duplicate: true, delete: false } }, startRename() {}, copy() {}, cut() {}, paste() {}, duplicate() {}, delete() {} };
const menu = editMenuItems(menuEditing.can.value, menuEditing);
expect(menu.map(item => [item.icon, item.disabled]), [['pencil', false], ['copy', false], ['scissors', true], ['clipboardPaste', true], ['copyPlus', false], ['trash2', true]], '右鍵選單依可用狀態停用項目，最後為刪除');
expect(menu.map(item => item.command), ['tree.rename', 'clipboard.copy', 'clipboard.cut', 'clipboard.paste', 'tree.duplicate', 'tree.delete'], '右鍵選單項目帶熱鍵 id');
expect(menu[4].text, '複製 3 份', '複製項目顯示選取數量');
expect(editMenuItems({ count: 0, copy: true, delete: true }, { copy() {}, delete() {} }).map(item => item.icon), ['copy', 'trash2'], '只列出有提供的動作');

testEditing().catch(error => assert(false, error.stack));

async function testForcedReload() {
  configureTree({ workspaceCounts: false });
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const files = { [ROOT]: [{ name: 'old.md', path: `${ROOT}\\old.md`, isDir: false }] };
  let first = true;
  const api = {
    list: async (path) => {
      const snapshot = files[path];
      if (first) {
        first = false;
        await gate;
      }
      return snapshot;
    }
  };
  const workspace = createWorkspaceTree({ api, storageKey: 'force', storage: createStorage(), sessionStore: createStorage() });
  const initial = workspace.setWorkspaces([{ path: ROOT, enabled: true }]);
  files[ROOT] = [{ name: 'new.md', path: `${ROOT}\\new.md`, isDir: false }];
  const reloaded = workspace.reload(ROOT);
  release();
  await Promise.all([initial, reloaded]);
  expect(workspace.entriesOf(ROOT).map(entry => entry.name), ['new.md'], '有舊的讀取請求在途中時，reload 仍會等它結束後重新讀取最新內容');
}

testForcedReload().catch(error => assert(false, error.stack));

async function testSystemClipboard() {
  configureTree({ workspaceCounts: false });
  const api = createFakeApi();
  let system = { supported: true, mode: '', paths: [] };
  const writes = [];
  const opened = [];
  const created = [];
  const messages = [];
  Object.assign(api, {
    clipboardRead: async () => system,
    clipboardWrite: async (paths, mode) => {
      writes.push([paths, mode]);
      system = { supported: true, mode: paths.length ? mode : '', paths };
      return true;
    },
    create: async (dir, name, content) => {
      api.calls.push(['create', dir, name, content]);
      return [name === 'a.md' ? { from: A, to: A, ok: false, detail: 'exists' } : { from: `${dir}\\${name}`, to: `${dir}\\${name}`, ok: true, detail: '' }];
    },
    open: async (path) => {
      if (path === A) throw new Error('denied');
      opened.push(path);
    }
  });
  const workspace = createWorkspaceTree({ api, storageKey: 'system', storage: createStorage(), sessionStore: createStorage() });
  const editing = createWorkspaceEditing(workspace, { api, onCreated: path => created.push(path), notify: text => messages.push(text) });
  await workspace.setWorkspaces([{ path: ROOT, enabled: true }]);

  editing.selection.replace([A]);
  editing.copy();
  editing.selection.replace([SRC]);
  await editing.paste();
  expect([writes.pop(), api.calls.pop()], [[[A], 'copy'], ['copy', [A], SRC]], '複製同時寫入系統剪貼簿');

  system = { supported: true, mode: 'copy', paths: ['E:\\out\\x.txt'] };
  editing.selection.replace([SRC]);
  await editing.paste();
  expect(api.calls.pop(), ['copy', ['E:\\out\\x.txt'], SRC], '貼上以系統剪貼簿內容為準');

  editing.selection.replace([A]);
  editing.cut();
  editing.selection.replace([SRC]);
  await editing.paste();
  await Promise.resolve();
  await editing.syncClipboard();
  expect([api.calls.pop(), editing.clipboard.value, writes.pop()], [['move', [A], SRC], null, [[], 'copy']], '剪下貼上後清空系統剪貼簿');

  editing.selection.replace([A]);
  editing.cut();
  system = { supported: true, mode: '', paths: [A] };
  await editing.syncClipboard();
  expect(editing.clipboard.value, { mode: 'cut', paths: [A] }, '系統剪貼簿沒有剪下標記時保留程式內的模式');
  await Promise.resolve();
  system = { supported: true, mode: '', paths: [] };
  await editing.syncClipboard();
  expect(editing.clipboard.value, null, '剪貼簿被其他程式改掉時取消剪下標記');

  editing.selection.replace([A]);
  await editing.startCreate();
  expect(editing.creating.value, ROOT, '選取檔案時在其所在資料夾新增');
  const before = api.calls.length;
  await editing.create(ROOT, '  ');
  expect([api.calls.length, editing.creating.value], [before, null], '空白檔名不建立');
  await editing.create(ROOT, 'a.md');
  expect([messages.pop(), created.length], ['已有同名項目：a.md', 0], '同名時提示且不回報建立');
  await editing.create(ROOT, 'new.md');
  expect([api.calls.pop(), created], [['create', ROOT, 'new.md', ''], [`${ROOT}\\new.md`]], '建立後回報新檔路徑，一般檔案為空檔');
  configureTree({ workspaceCounts: false, newFileColumn: 'name' });
  await editing.create(ROOT, 'data.CSV');
  await editing.create(ROOT, 'note.md');
  expect([api.calls.splice(-2).map(call => call[3])], [['name\n', '']], 'csv、tsv 寫入預設欄名，其他類型維持空檔');
  configureTree({ workspaceCounts: false });

  editing.selection.clear();
  system = { supported: true, mode: 'copy', paths: ['E:\\out\\y.txt'] };
  await editing.paste();
  expect(api.calls.pop(), ['copy', ['E:\\out\\y.txt'], ROOT], '沒有選取時貼到第一個工作區');

  editing.selection.replace([A, SRC]);
  await editing.openDefault();
  expect([opened, messages.pop()], [[SRC], '無法開啟：a.md'], '以預設應用程式開啟選取項目，失敗時提示');
}

testSystemClipboard().catch(error => assert(false, error.stack));

async function testFailedCutPaste() {
  configureTree({ workspaceCounts: false });
  const FILE = `${ROOT}\\a.md`;
  const DIR = `${ROOT}\\dir`;
  const api = {
    list: async (path) => (path === ROOT ? [{ name: 'dir', path: DIR, isDir: true }, { name: 'a.md', path: FILE, isDir: false }] : []),
    move: async (paths) => paths.map(path => ({ from: path, to: `${DIR}\\a.md`, ok: false, detail: 'exists' }))
  };
  const workspace = createWorkspaceTree({ api, storageKey: 'cutfail', storage: createStorage(), sessionStore: createStorage() });
  const messages = [];
  const editing = createWorkspaceEditing(workspace, { api, notify: text => messages.push(text) });
  await workspace.setWorkspaces([{ path: ROOT, enabled: true }]);
  editing.selection.replace([FILE]);
  editing.cut();
  editing.selection.replace([DIR]);
  await editing.paste();
  expect([messages.pop(), editing.clipboard.value, editing.isCut(FILE)], ['已有同名項目：a.md', { mode: 'cut', paths: [FILE] }, true], '剪下後貼上失敗時保留剪貼簿與剪下標記，可再貼一次');
}

testFailedCutPaste().catch(error => assert(false, error.stack));
