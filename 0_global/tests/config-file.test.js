import { loadStoredConfig, saveStoredConfig } from '../src/sources/page.js';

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

const memoryStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    data
  };
};
const fakeApi = (file) => {
  const saved = [];
  return {
    saved,
    read: async () => {
      if (file instanceof Error) throw file;
      return file;
    },
    save: async (config) => {
      saved.push(config);
      return { success: true };
    }
  };
};
const LISTS = { locales: [], settings: [{ path: 'D:/a.yaml', enabled: true }], hotkeys: [] };
const EMPTY = { locales: [], settings: [], hotkeys: [] };

(async () => {
  const fromFile = fakeApi({ exists: true, lists: LISTS, language: 'ja' });
  const mirror = memoryStorage({ config_language: 'en' });
  expect(await loadStoredConfig(fromFile, mirror), { lists: LISTS, language: 'ja', workspaces: null, pinnedTabs: null }, '檔案存在時以檔案為準');
  expect(fromFile.saved, [], '讀到檔案時不寫回');
  expect(mirror.getItem('config_language'), 'ja', '讀到檔案後同步一份到 localStorage');

  const migrate = fakeApi({ exists: false });
  const oldStorage = memoryStorage({ config_lists: JSON.stringify(LISTS), config_language: 'ja' });
  expect(await loadStoredConfig(migrate, oldStorage), { lists: LISTS, language: 'ja', workspaces: null, pinnedTabs: null }, '檔案不存在時沿用 localStorage 的舊資料');
  expect(migrate.saved, [{ language: 'ja', lists: LISTS }], '舊資料寫進檔案');

  const fresh = fakeApi({ exists: false });
  expect(await loadStoredConfig(fresh, memoryStorage()), { lists: EMPTY, language: 'auto', workspaces: null, pinnedTabs: null }, '都沒有資料時使用預設');
  expect(fresh.saved, [], '沒有舊資料時不建立檔案');

  const emptyLocal = fakeApi({ exists: false });
  await loadStoredConfig(emptyLocal, memoryStorage({ config_lists: JSON.stringify(EMPTY), config_language: 'auto' }));
  expect(emptyLocal.saved, [], 'localStorage 只有空設定時不建立檔案，以免蓋過其他 port 的設定');

  const emptyFile = fakeApi({ exists: true, lists: EMPTY, language: 'auto' });
  expect(await loadStoredConfig(emptyFile, memoryStorage({ config_lists: JSON.stringify(LISTS) })), { lists: LISTS, language: 'auto', workspaces: null, pinnedTabs: null }, '檔案是空設定而本頁有資料時，改用本頁資料');
  expect(emptyFile.saved, [{ language: 'auto', lists: LISTS }], '並寫進檔案');

  const filledFile = fakeApi({ exists: true, lists: LISTS, language: 'ja' });
  expect(await loadStoredConfig(filledFile, memoryStorage({ config_language: 'en' })), { lists: LISTS, language: 'ja', workspaces: null, pinnedTabs: null }, '檔案有資料時不被本頁資料取代');
  expect(filledFile.saved, [], '不寫回');

  const WORKSPACES = [{ path: 'D:/work', enabled: true }];
  const withWorkspaces = fakeApi({ exists: true, lists: { ...EMPTY, workspaces: WORKSPACES }, language: 'auto', pinnedTabs: ['D:/a.csv'] });
  const loadedExtras = await loadStoredConfig(withWorkspaces, memoryStorage({ config_lists: JSON.stringify(LISTS) }));
  expect([loadedExtras.workspaces, loadedExtras.pinnedTabs, Object.keys(loadedExtras.lists)], [WORKSPACES, ['D:/a.csv'], ['locales', 'settings', 'hotkeys']], '回傳檔案中 lists 內的工作區清單與釘選分頁，設定清單不含工作區');
  expect(withWorkspaces.saved, [{ language: 'auto', lists: LISTS }], '搬移設定清單時不送工作區，由後端保留原有的工作區清單');

  const ordered = fakeApi({ exists: true });
  await saveStoredConfig({ lists: { tables: [], ...LISTS }, language: 'ja', workspaces: WORKSPACES, pinnedTabs: ['D:/a.csv'] }, ordered, memoryStorage());
  expect([Object.keys(ordered.saved[0]), Object.keys(ordered.saved[0].lists)], [['language', 'lists', 'pinnedTabs'], ['locales', 'settings', 'hotkeys', 'workspaces', 'tables']], '寫入檔案時依面板順序排列');

  const offline = fakeApi(new Error('HTTP 404'));
  expect(await loadStoredConfig(offline, oldStorage), { lists: LISTS, language: 'ja' }, '讀不到後端時退回 localStorage，工作區清單為 undefined（只用 localStorage）');

  const saving = fakeApi({ exists: true });
  const storage = memoryStorage();
  saveStoredConfig({ lists: EMPTY, language: 'en' }, saving, storage);
  await saveStoredConfig({ lists: LISTS, language: 'ja' }, saving, storage);
  expect(saving.saved.map(config => config.language), ['en', 'ja'], '依序寫入檔案，不會後發先至');
  expect([storage.getItem('config_language'), JSON.parse(storage.getItem('config_lists'))], ['ja', LISTS], '同時寫一份到 localStorage');

  const failing = { read: async () => ({}), save: async () => { throw new Error('boom'); } };
  expect(await saveStoredConfig({ lists: LISTS, language: 'ja' }, failing, memoryStorage()), { ok: false, error: 'boom' }, '寫入失敗時回報錯誤');
  expect(await saveStoredConfig({ lists: LISTS, language: 'en' }, saving, memoryStorage()), { ok: true }, '前一次寫入失敗不影響之後的寫入');
  expect(saving.saved.at(-1).language, 'en', '之後的寫入照常送出');

  const migrateFailing = { read: async () => ({ exists: false }), save: async () => { throw new Error('locked'); } };
  expect((await loadStoredConfig(migrateFailing, memoryStorage({ config_language: 'ja' }))).saveError, 'locked', '搬移舊資料失敗時回報錯誤');

  const broken = fakeApi(new Error('invalid_file: Expecting value'));
  const brokenStorage = memoryStorage({ config_language: 'ja' });
  const loaded = await loadStoredConfig(broken, brokenStorage);
  expect([loaded.language, loaded.fileError], ['ja', 'invalid_file: Expecting value'], '檔案格式錯誤時退回 localStorage 並回報原因');
  expect(await saveStoredConfig({ lists: LISTS, language: 'en' }, broken, brokenStorage), { ok: false, error: 'invalid_file' }, '檔案格式錯誤時不寫入檔案');
  expect([broken.saved, brokenStorage.getItem('config_language')], [[], 'en'], '只寫 localStorage，手動編輯的檔案不被覆蓋');
  await loadStoredConfig(fakeApi({ exists: true, lists: LISTS, language: 'ja' }), memoryStorage());
  expect(await saveStoredConfig({ lists: LISTS, language: 'ja' }, saving, memoryStorage()), { ok: true }, '檔案修正後恢復寫入');
})();
