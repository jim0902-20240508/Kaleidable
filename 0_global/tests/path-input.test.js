import { folderQuery, pathSuggestions } from '../src/controls/path-input.js';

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

expect(folderQuery('D:/work/Ab'), { folderText: 'D:/work/', folder: 'D:/work', prefix: 'ab' }, '切出資料夾與小寫前綴');
expect(folderQuery('"D:\\work\\'), { folderText: 'D:/work/', folder: 'D:/work', prefix: '' }, '去掉開頭引號並把反斜線改成斜線');
expect(folderQuery('D:/').folder, 'D:/', '磁碟根目錄保留結尾斜線');
expect(folderQuery('notes'), null, '沒有分隔符號時不建議');

const entries = [{ name: 'Alpha', isDir: true }, { name: 'alpha.csv', isDir: false }, { name: 'beta.csv', isDir: false }];
expect(pathSuggestions(folderQuery('D:/w/al'), entries).items.map(item => [item.label, item.insert]), [['Alpha/', 'D:/w/Alpha/'], ['alpha.csv', 'D:/w/alpha.csv']], '不分大小寫比對開頭，資料夾結尾加斜線');
expect(pathSuggestions(folderQuery('D:/w/'), null).items, [], '資料夾讀不到時沒有建議');
