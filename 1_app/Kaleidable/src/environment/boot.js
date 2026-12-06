import { t } from '@global/config/locales.js';
import { api } from './api.js';
import { initTooltip } from './tooltip.js';
import { loadConfig } from '../config/load.js';
import { applyConfig, applyScale } from '../config/apply.js';
import { initDocuments } from '../tabs/file.js';
import { loadMath } from '../markdown/math.js';
import { preloadEditor } from '../markdown/editor.js';
import { applyServerPathRule } from '@global/files/api.js';

const ctx = {};

initTooltip();

document.addEventListener('focusin', (e) => { // 關閉所有輸入框的自動填入下拉選單
  if (e.target && e.target.tagName === 'INPUT') {
    e.target.setAttribute('autocomplete', 'off');
  }
}, true);

function injectCss(href) {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}

export async function boot() {
  const pathRuleApplied = applyServerPathRule(localStorage.getItem('active_tab') || localStorage.getItem('last_path') || '');
  const mathLoaded = loadMath();
  let constants = {};
  try {
    constants = applyConfig((await loadConfig()).constants);
  } catch (err) {
    console.error('載入設定檔失敗:', err);
  }
  await pathRuleApplied;

  let modules = [];
  try {
    const data = await api.getModules();
    modules = data.modules || [];
  } catch (err) {
    console.warn('無法取得模組清單:', err.message);
  }

  for (const mod of modules) { // 依模組清單順序載入各前端進入點
    for (const css of mod.css || []) {
      injectCss(`/${css}`);
    }
    for (const entry of mod.entry || []) {
      try {
        const module = await import(`/${entry}`);
        if (module && typeof module.init === 'function') {
          module.init(ctx);
        }
      } catch (err) {
        console.warn(`${entry} 模組載入失敗:`, err.message);
      }
    }
  }


  applyScale(constants.scale || 100);
  await mathLoaded;
  if (ctx.TableView) ctx.documents = initDocuments(ctx);
  preloadEditor();

  if (!ctx.TableView) { // 表格模組未安裝時，主區顯示提示
    const container = document.getElementById('document-content');
    if (container) {
      container.innerHTML = `<div class="error-msg">${t('app.module_missing')}</div>`;
    }
  }
}
