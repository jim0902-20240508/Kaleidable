import { createWorkspaceTree, flattenWorkspaceTree, MISSING_FOLDER, cleanWorkspacePath, baseName, normalizeWorkspaces, formatCount, isInsidePath, remapPath } from '../src/workspace/state.js';
import { pathKey, pathsCaseSensitive, setPathRule } from '../src/workspace/path-rule.js';
import { configureTree } from '../src/list/tree.js';
import { matchFileIcon, matchFolderIcon } from '../src/workspace/icon-theme.js';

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

const createStorage = (initial = {}) => {
  const data = { ...initial };
  return { getItem: key => data[key] ?? null, setItem: (key, value) => { data[key] = value; }, data };
};

const ROOT = 'D:\\work';
const SRC = 'D:\\work\\src';
const LIB = 'D:\\work\\src\\lib';
const FILES = {
  [ROOT]: [{ name: 'src', path: SRC, isDir: true }, { name: 'a.md', path: 'D:\\work\\a.md', isDir: false }],
  [SRC]: [{ name: 'lib', path: LIB, isDir: true }, { name: 'b.js', path: 'D:\\work\\src\\b.js', isDir: false }],
  [LIB]: [{ name: 'deep.js', path: 'D:\\work\\src\\lib\\deep.js', isDir: false }]
};
const calls = [];
const api = {
  list: async (path) => {
    calls.push(path);
    if (!FILES[path]) throw new Error('missing');
    return FILES[path];
  }
};
const names = (nodes) => nodes.map(node => [node.entry.name, names(node.children)]);

expect(cleanWorkspacePath('  "D:\\work\\"  '), ROOT, '路徑去除引號與結尾斜線');
expect(cleanWorkspacePath('D:\\'), 'D:\\', '磁碟根目錄保留斜線');
expect(baseName(SRC), 'src', '取出資料夾名稱');
expect(normalizeWorkspaces([ROOT, { path: '"D:\\x\\"', enabled: false }]), [{ path: ROOT, enabled: true }, { path: 'D:\\x', enabled: false }], '舊格式字串轉為啟用的列，路徑清理');

async function testWorkspaces() {
  const storage = createStorage({ ws_workspaces: JSON.stringify([ROOT]) });
  const workspace = createWorkspaceTree({ api, storageKey: 'ws', storage });
  expect(workspace.workspaces.value, [{ path: ROOT, enabled: true }], '讀取舊格式的工作區');

  await workspace.setWorkspaces([{ path: ROOT, enabled: false }]);
  expect(workspace.visibleWorkspaces.value, [], '停用的工作區不顯示');

  calls.length = 0;
  await workspace.setWorkspaces([{ path: ROOT, enabled: true }, { path: 'D:\\nope', enabled: true }]);
  expect(calls, [ROOT, 'D:\\nope'], '新出現的工作區立即讀取');
  assert(workspace.isExpanded(ROOT), '預設層級 2 時新工作區自動展開');
  expect(workspace.entriesOf('D:\\nope'), null, '讀不到的資料夾標記為失敗');

  const missingTree = createWorkspaceTree({ api: { list: async () => MISSING_FOLDER }, storageKey: 'missing', storage: createStorage() });
  await missingTree.setWorkspaces([{ path: 'D:\\gone', enabled: true }]);
  expect(missingTree.visibleTree.value[0].status, 'missing', '不存在的資料夾顯示為路徑失效');
  expect(flattenWorkspaceTree(missingTree.visibleTree.value).map(row => [row.status || row.node.entry.name, row.depth]), [['gone', 0], ['missing', 1]], '攤平時讀取狀態另成一列');
  expect(JSON.parse(storage.data.ws_workspaces), [{ path: ROOT, enabled: true }, { path: 'D:\\nope', enabled: true }], '工作區存到 storage');

  calls.length = 0;
  await workspace.toggle(SRC);
  await workspace.toggle(SRC);
  await workspace.toggle(SRC);
  expect(calls, [SRC], '再次展開使用前端緩存');

  calls.length = 0;
  await workspace.refresh();
  expect(calls.sort(), ['D:\\nope', ROOT, SRC], '重新整理重讀已展開的資料夾（含先前失敗的），並保留原本的大小寫');

  const restored = createWorkspaceTree({ api, storageKey: 'ws', storage });
  assert(restored.isExpanded(SRC), '重新建立時還原展開狀態');
  expect(restored.entriesOf(ROOT), undefined, '內容不保存，重新開啟時再讀取');

  await workspace.setWorkspaces([{ path: ROOT, enabled: true }]);
  expect(names(workspace.visibleTree.value), [['work', [['src', [['lib', []], ['b.js', []]]], ['a.md', []]]]], '可見樹依展開狀態組成');
  expect(workspace.formatTreeAsText(), '- work\n  - src\n    - lib\n    - b.js\n  - a.md\n', '複製可見樹為縮排清單');

  workspace.searchText.value = 'B.JS';
  expect(names(workspace.visibleTree.value), [['work', [['src', [['b.js', []]]]]]], '搜尋不分大小寫，保留符合項目的上層');
  workspace.searchText.value = 'deep';
  expect(names(workspace.visibleTree.value), [], '搜尋只比對已讀取的項目');

  await workspace.resetView();
  expect([workspace.searchText.value, workspace.expandLevel.value, workspace.expanded.value], ['', 2, [ROOT]], '重置清空搜尋並回到預設層級');
}

async function testExpandLevel() {
  const storage = createStorage({ level_workspaces: JSON.stringify([{ path: ROOT, enabled: true }]) });
  const workspace = createWorkspaceTree({ api, storageKey: 'level', storage });
  expect(workspace.expandLevel.value, 2, '預設層級 2：只展開工作區根目錄');

  await workspace.setExpandLevel(3);
  assert(workspace.isExpanded(ROOT) && workspace.isExpanded(SRC) && !workspace.isExpanded(LIB), '層級 3 展開根目錄與第二層資料夾');
  expect(storage.data.level_level, '3', '層級存到 storage');

  await workspace.setExpandLevel(1);
  expect(workspace.expanded.value, [], '層級 1 全部收合');

  const stale = workspace.setExpandLevel(3);
  await workspace.setExpandLevel(2);
  await stale;
  expect(workspace.expanded.value, [ROOT], '拖曳中較早的層級結果被忽略，只保留最後一次');
}

const FAIL_PATH = 'D:\\fail';
const settle = () => new Promise(resolve => setTimeout(resolve));

async function testCounts() {
  const countCalls = [];
  const countApi = {
    ...api,
    count: async (path) => {
      countCalls.push(path);
      if (path === FAIL_PATH) throw new Error('count failed');
      return {
        [ROOT]: { direct: 2, total: 5, truncated: false },
        [SRC]: { direct: 2, total: 3, truncated: false },
        [LIB]: { direct: 1, total: 1, truncated: true }
      };
    }
  };
  configureTree({ workspaceCounts: true });
  const workspace = createWorkspaceTree({ api: countApi, storageKey: 'cnt', storage: createStorage() });
  await workspace.setWorkspaces([{ path: ROOT, enabled: true }]);
  await settle();
  expect(countCalls, [ROOT], '載入資料夾後統計該資料夾與其子資料夾');
  const rootNode = workspace.visibleTree.value[0];
  expect(rootNode.count, { direct: 2, total: 5, truncated: false }, '根節點帶統計');
  expect(rootNode.children.map(node => node.count), [{ direct: 2, total: 3, truncated: false }, undefined], '資料夾節點有統計，檔案沒有');

  workspace.searchText.value = 'a.md';
  expect(workspace.visibleTree.value[0].count.total, 5, '搜尋時統計仍是完整數量');
  workspace.searchText.value = '';

  configureTree({ workspaceCounts: false });
  countCalls.length = 0;
  await workspace.toggle(SRC);
  await workspace.toggle(SRC);
  await workspace.refresh();
  await settle();
  expect(countCalls, [], '關閉工作區數量後不呼叫統計');

  configureTree({ workspaceCounts: true });
  const failing = createWorkspaceTree({ api: countApi, storageKey: 'failcnt', storage: createStorage() });
  await failing.setWorkspaces([{ path: ROOT, enabled: true }]);
  await failing.loadCounts(FAIL_PATH);
  expect(failing.visibleTree.value.length, 1, '統計失敗不影響列表');
}

expect([formatCount({ direct: 3, total: 12 }), formatCount({ direct: 3, total: 999 })], ['3/12', '3/999'], '數量以 直接/總數 顯示，999 以內精確');
expect([formatCount({ direct: 12, total: 1000 }), formatCount({ direct: 12, total: 40, truncated: true }), formatCount({ direct: 1500, total: 1500, truncated: true })], ['12/999+', '12/999+', '999+/999+'], '超過 999 或被截斷時顯示 999+');
expect([formatCount({ direct: 0, total: 0 }), formatCount(undefined)], [null, null], '空資料夾與沒有統計時不顯示');

async function testWorkspaceStore() {
  const fakeStore = (stored) => {
    const saved = [];
    return { saved, load: async () => stored, save: (list) => { saved.push(list); } };
  };
  const FILE_LIST = [{ path: ROOT, enabled: true }];

  const fromFile = fakeStore(FILE_LIST);
  const adopted = createWorkspaceTree({ api, storageKey: 'store_a', storage: createStorage({ store_a_workspaces: JSON.stringify(['D:/old']) }), store: fromFile });
  await adopted.connected;
  expect(adopted.workspaces.value, FILE_LIST, '檔案有工作區清單時改用檔案的清單');
  expect(fromFile.saved, [], '採用檔案的清單時不寫回');
  await adopted.setWorkspaces([]);
  expect(fromFile.saved, [[]], '之後的修改寫回檔案');

  const migrate = fakeStore(null);
  const migrated = createWorkspaceTree({ api, storageKey: 'store_b', storage: createStorage({ store_b_workspaces: JSON.stringify([ROOT]) }), store: migrate });
  await migrated.connected;
  expect(migrate.saved, [FILE_LIST], '檔案沒有工作區清單時，把本機的清單寫進檔案');

  const emptyLocal = fakeStore(null);
  await createWorkspaceTree({ api, storageKey: 'store_c', storage: createStorage(), store: emptyLocal }).connected;
  expect(emptyLocal.saved, [], '本機沒有工作區清單時不寫入檔案');

  const early = fakeStore(FILE_LIST);
  const editedEarly = createWorkspaceTree({ api, storageKey: 'store_e', storage: createStorage(), store: early });
  editedEarly.setWorkspaces([{ path: 'D:/new', enabled: true }]);
  await editedEarly.connected;
  expect([editedEarly.workspaces.value, early.saved], [[{ path: 'D:/new', enabled: true }], [[{ path: 'D:/new', enabled: true }]]], '讀完設定前的修改不被檔案的清單蓋掉，並寫進檔案');

  const offline = fakeStore(undefined);
  const local = createWorkspaceTree({ api, storageKey: 'store_d', storage: createStorage({ store_d_workspaces: JSON.stringify([ROOT]) }), store: offline });
  await local.connected;
  await local.setWorkspaces([]);
  expect([local.workspaces.value, offline.saved], [[], []], '讀不到檔案時只用 localStorage，不寫檔案');
}

testWorkspaces()
  .then(testExpandLevel)
  .then(testCounts)
  .then(testWorkspaceStore)
  .catch(error => assert(false, error.message));

const table = {
  file: 'file.svg',
  folder: 'folder.svg',
  folderExpanded: 'folder-open.svg',
  fileNames: { 'package.json': 'nodejs.svg' },
  fileExtensions: { ts: 'typescript.svg', 'test.ts': 'test-ts.svg', md: 'markdown.svg' },
  folderNames: { src: 'folder-src.svg' },
  folderNamesExpanded: { src: 'folder-src-open.svg' }
};
expect(matchFileIcon(table, 'Package.json'), 'nodejs.svg', '完整檔名優先，不分大小寫');
expect(matchFileIcon(table, 'a.test.ts'), 'test-ts.svg', '較長的副檔名優先');
expect(matchFileIcon(table, 'b.ts'), 'typescript.svg', '依副檔名比對');
expect(matchFileIcon(table, 'c.xyz'), 'file.svg', '未知副檔名使用預設圖示');
expect(matchFileIcon(table, 'Makefile'), 'file.svg', '沒有副檔名使用預設圖示');
expect([matchFolderIcon(table, 'src', false), matchFolderIcon(table, 'src', true)], ['folder-src.svg', 'folder-src-open.svg'], '資料夾依名稱與展開狀態選擇圖示');
expect(matchFolderIcon(table, 'other', true), 'folder-open.svg', '未知資料夾使用預設圖示');

{
  expect(pathsCaseSensitive(), false, '沒有向後端查詢時預設不分大小寫');
  expect([isInsidePath('D:/X/a.csv', 'd:/x'), remapPath('d:/x/sub/a.csv', { 'D:/X': 'D:/Y' })], [true, 'D:/Y/sub/a.csv'], '不分大小寫時比對與改寫忽略大小寫');
  expect([pathKey('D:\\X\\a.csv'), pathKey('d:/x/a.csv/'), isInsidePath('D:\\X\\sub\\a.csv', 'd:/x'), isInsidePath('D:/XX/a.csv', 'D:/X')], ['d:/x/a.csv', 'd:/x/a.csv', true, false], '反斜線與斜線視為相同，前綴相同的其他資料夾不算在內');
  setPathRule({ caseSensitive: true, backslashSeparator: false });
  expect([isInsidePath('/data/foo/x.csv', '/data/Foo'), remapPath('/data/foo/x.csv', { '/data/Foo': '/data/Bar' }), remapPath('/data/Foo/x.csv', { '/data/Foo': '/data/Bar' })], [false, '/data/foo/x.csv', '/data/Bar/x.csv'], '區分大小寫時大小寫不同的資料夾不受影響');
  expect([pathKey('/data/x\\y.csv'), isInsidePath('/data/x\\y.csv', '/data/x')], ['/data/x\\y.csv', false], '反斜線不是分隔符號的平台上，反斜線保留為檔名的一部分');
  setPathRule({});
  expect([pathsCaseSensitive(), pathKey('D:\\X')], [false, 'd:/x'], '空規則回到預設');
}
