import { addStrings, language, matchLanguage, setLanguage, t } from '../src/config/locales.js';

const assert = (condition, message) => {
  if (!condition) {
    console.log('FAIL', message);
    process.exitCode = 1;
  } else {
    console.log('ok', message);
  }
};
const expect = (actual, expected, message) => assert(actual === expected, `${message}（得到 ${actual}）`);

expect(matchLanguage('en-US', ['zh-TW', 'en']), 'en', '地區代號退回同語言');
expect(matchLanguage('ZH-tw', ['zh-TW', 'en']), 'zh-TW', '大小寫不同仍完全比對');
expect(matchLanguage('zh', ['zh-TW', 'en']), 'zh-TW', '只有語言代號時比對同語言');
expect(matchLanguage('fr', ['zh-TW', 'en']), 'zh-TW', '沒有的語言退回 zh-TW');

expect(t('item.close'), '關閉', '預設語言為 zh-TW');
expect(t('outline.copied', { count: 3 }), '已複製至剪貼簿 (3 個標題)', '代入參數');
expect(t('not.exist'), 'not.exist', '找不到的鍵顯示鍵名');

addStrings({ LANGUAGES: ['zh-TW', 'en', 'ja'], STRINGS: { 'demo.only_tw': { 'zh-TW': '只有中文' }, 'demo.hello': { 'zh-TW': '你好', en: 'Hello', ja: 'こんにちは' } } });
setLanguage('ja-JP');
expect(language.value, 'ja', '加入專案字串後可選新語言');
expect(t('demo.hello'), 'こんにちは', '專案字串依語言顯示');
expect(t('demo.only_tw'), '只有中文', '缺翻譯時退回 zh-TW');
setLanguage('en');
expect(t('tabs.copied', { text: 'a' }), 'Copied: a', '全域字串切換成英文');
