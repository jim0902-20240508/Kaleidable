import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listMarkerRange, toggleBulletList, toggleNumberedList } from '../src/markdown/commands/lists.js';
import { shiftHeading, sortLines, toggleCallout } from '../src/markdown/commands/lines.js';
import { createCharacterMap, traditionalChanges } from '../src/markdown/commands/traditional.js';
import { findUrls } from '../src/environment/url-link.js';

const OPTIONS = { bullets: ['•', '◦'], customBullets: false, numberScheme: 'inherited-arabic' };

function apply(toggle, lines, options = {}, indexes = lines.map((_, index) => index)) {
  const result = [...lines];
  toggle(lines, indexes, { ...OPTIONS, ...options }).forEach(({ index, text }) => { result[index] = text; });
  return result;
}

test('項目清單加上與移除符號，略過空白行', () => {
  const added = apply(toggleBulletList, ['a', '', '    b', '1. c']);
  assert.deepEqual(added, ['- a', '', '    - b', '- c']);
  assert.deepEqual(apply(toggleBulletList, added), ['a', '', '    b', 'c']);
  assert.deepEqual(apply(toggleBulletList, ['* a', '+ b']), ['a', 'b']);
});

test('自訂符號依縮排層級循環', () => {
  const custom = { customBullets: true };
  const added = apply(toggleBulletList, ['- a', '\tb', '\t\tc'], custom);
  assert.deepEqual(added, ['•a', '\t◦b', '\t\t•c']);
  assert.deepEqual(apply(toggleBulletList, added, custom), ['a', '\tb', '\t\tc']);
});

test('粗體、負數與小數不當成清單符號', () => {
  assert.deepEqual(apply(toggleBulletList, ['**粗體**', '-5', '1.5 倍', 'Hello. world']), ['- **粗體**', '- -5', '- 1.5 倍', '- Hello. world']);
  assert.deepEqual(apply(toggleNumberedList, ['1.5 倍']), ['1. 1.5 倍']);
});

test('編號清單依層級編號、接續前文，再切換一次移除', () => {
  const added = apply(toggleNumberedList, ['a', '    b', '    c', 'd']);
  assert.deepEqual(added, ['1. a', '    1.1. b', '    1.2. c', '2. d']);
  assert.deepEqual(apply(toggleNumberedList, added), ['a', '    b', '    c', 'd']);
  assert.deepEqual(apply(toggleNumberedList, ['1. a', '- b'], {}, [1]), ['1. a', '2. b']);
  assert.deepEqual(apply(toggleNumberedList, ['1. a', '文字', 'b'], {}, [2]), ['1. a', '文字', '1. b']);
});

test('各種編號樣式都能加上並移除', () => {
  const lines = Array.from({ length: 21 }, (_, index) => `內容${index}`);
  const expected = {
    'inherited-arabic': '11. ', 'arabic-only': '11. ', 'circled-open': '⑪ ', 'circled-solid': '⓫ ', 'chinese-style': '十一、', 'alphabet-toggle': 'K. ', 'roman-toggle': 'XI. ',
  };
  Object.entries(expected).forEach(([numberScheme, marker]) => {
    const added = apply(toggleNumberedList, lines, { numberScheme });
    assert.equal(added[10], `${marker}內容10`, numberScheme);
    assert.deepEqual(apply(toggleNumberedList, added, { numberScheme }), lines, numberScheme);
  });
});

test('標題最多 9 層，H1 調高變成一般文字', () => {
  assert.equal(shiftHeading('## a', -1), '# a');
  assert.equal(shiftHeading('# a', -1), 'a');
  assert.equal(shiftHeading(`${'#'.repeat(8)} a`, 1), `${'#'.repeat(9)} a`);
  assert.equal(shiftHeading(`${'#'.repeat(9)} a`, 1), `${'#'.repeat(9)} a`);
  assert.equal(shiftHeading('a', 1), 'a');
});

test('Callout 加上後可還原', () => {
  const added = toggleCallout(['標題', '內容', ''], 'tip');
  assert.deepEqual(added, ['> [!tip] 標題', '> 內容', '> ']);
  assert.deepEqual(toggleCallout(added, 'tip'), ['標題', '內容', '']);
});

test('排序依數字大小，語系無效時仍可排序，且不改變原清單', () => {
  const lines = ['a10', 'a2', 'a1'];
  assert.deepEqual(sortLines(lines, 'en'), ['a1', 'a2', 'a10']);
  assert.deepEqual(sortLines(lines, '無效'), ['a1', 'a2', 'a10']);
  assert.deepEqual(lines, ['a10', 'a2', 'a1']);
});

test('簡轉繁逐字對照，位置以 UTF-16 計算', () => {
  const map = createCharacterMap({ S: '万𫗧', T: '萬餗' });
  assert.deepEqual(traditionalChanges('😀万𫗧a', map), [{ from: 2, to: 3, insert: '萬' }, { from: 3, to: 5, insert: '餗' }]);
});

test('找出網址並去掉多餘的標點，重複的只留一個', () => {
  assert.deepEqual(findUrls('[a](https://a.b/c) 見 https://a.b/c。'), ['https://a.b/c']);
  assert.deepEqual(findUrls('https://x.y/a_(b) (http://z.w/?q=1), **https://m.n**'), ['https://x.y/a_(b)', 'http://z.w/?q=1', 'https://m.n']);
  assert.deepEqual(findUrls('file:///C:/a javascript:alert(1) http://'), []);
});

test('listMarkerRange 找出標準、自訂符號與各種編號', () => {
  const options = { bullets: ['•'], numberScheme: 'inherited-arabic' };
  const markerOf = (line, settings = options) => {
    const range = listMarkerRange(line, settings);
    return range && line.slice(range.from, range.to);
  };
  const cases = [['- a', '-'], ['    1.1. a', '1.1.'], ['① a', '①'], ['一、a', '一、'], ['（一）a', '（一）'], ['• a', '•'], ['**a**', null], ['3.14', null], ['a', null]];
  cases.forEach(([line, marker]) => assert.equal(markerOf(line), marker, line));
  assert.equal(markerOf('A. a'), null);
  assert.equal(markerOf('A. a', { ...options, numberScheme: 'alphabet-toggle' }), 'A.');
});
