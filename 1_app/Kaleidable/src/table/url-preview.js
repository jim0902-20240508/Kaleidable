// # 1 網址浮動預覽模組
// ## 1-1 預覽狀態與彈窗元件

import { t } from '@global/config/locales.js';
import { attachTooltip } from '@global/overlay/tooltip.js';
import { getTooltipConfig } from '../environment/tooltip.js';

const WEB_ADDRESS = /^https?:\/\//i;

let previewEl = null;
let activeUrl = null;
let previewCloseTimer = null;
let isMouseOverPreview = false;

function cancelPreviewHide() {
  if (previewCloseTimer != null) {
    clearTimeout(previewCloseTimer);
    previewCloseTimer = null;
  }
}

function schedulePreviewHide() {
  cancelPreviewHide();
  previewCloseTimer = setTimeout(() => {
    hideUrlPreview();
    previewCloseTimer = null;
  }, getTooltipConfig().hideDelay);
}

function getPreviewPopup() {
  if (previewEl) return previewEl;

  previewEl = document.createElement('div');
  previewEl.className = 'url-preview-popup';
  previewEl.style.display = 'none';

  previewEl.innerHTML = `
    <div class="url-preview-header">
      <div class="url-preview-title" id="url-preview-title">${t('url_preview.title')}</div>
      <div class="url-preview-actions">
        <a class="url-preview-btn" id="url-preview-open" target="_blank" rel="noopener">↗</a>
        <button class="url-preview-btn" id="url-preview-close">✕</button>
      </div>
    </div>
    <div class="url-preview-body" id="url-preview-body"></div>
  `;

  previewEl.addEventListener('mouseenter', () => {
    isMouseOverPreview = true;
    cancelPreviewHide();
  });

  previewEl.addEventListener('mouseleave', () => {
    isMouseOverPreview = false;
    schedulePreviewHide();
  });

  document.body.appendChild(previewEl);
  attachTooltip(previewEl.querySelector('#url-preview-open'), () => t('url_preview.open'));
  attachTooltip(previewEl.querySelector('#url-preview-close'), () => t('url_preview.close'));

  const closeBtn = previewEl.querySelector('#url-preview-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', hideUrlPreview);
  }

  return previewEl;
}

// ## 1-2 浮動位置與顯示邏輯

export function showUrlPreview(url, posX, posY) {
  if (!url) return;
  activeUrl = url;
  cancelPreviewHide();

  const popup = getPreviewPopup();
  const titleEl = popup.querySelector('#url-preview-title');
  const openLink = popup.querySelector('#url-preview-open');
  const bodyEl = popup.querySelector('#url-preview-body');

  if (titleEl) titleEl.textContent = url;
  if (openLink) openLink.href = url;

  bodyEl.innerHTML = '';
  popup.style.display = 'flex';

  const iframe = document.createElement('iframe');
  iframe.className = 'url-preview-iframe';
  iframe.src = url;
  iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups');

  bodyEl.appendChild(iframe);

  const popWidth = 520;
  const popHeight = 380;
  const gap = 12;

  let left = posX + gap;
  let top = posY + gap;

  if (left + popWidth > window.innerWidth) {
    left = Math.max(10, posX - popWidth - gap);
  }
  if (top + popHeight > window.innerHeight) {
    top = Math.max(10, posY - popHeight - gap);
  }

  popup.style.left = `${left}px`;
  popup.style.top = `${top}px`;
}

export function hideUrlPreview() {
  cancelPreviewHide();
  if (previewEl) {
    previewEl.style.display = 'none';
    const bodyEl = previewEl.querySelector('#url-preview-body');
    if (bodyEl) bodyEl.innerHTML = '';
  }
  activeUrl = null;
  isMouseOverPreview = false;
}

// ## 1-3 全域事件綁定與初始化

export function init(ctx) {
  let isCtrlDown = false;

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Control' || e.key === 'Meta') {
      isCtrlDown = true;
    }
    if (e.key === 'Escape') {
      hideUrlPreview();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.key === 'Control' || e.key === 'Meta') {
      isCtrlDown = false;
      const isCurrentlyOverPreview = isMouseOverPreview || (previewEl && previewEl.matches(':hover'));
      if (!isCurrentlyOverPreview) {
        schedulePreviewHide();
      }
    }
  });

  document.addEventListener('mouseover', (e) => {
    if (!isCtrlDown && !e.ctrlKey && !e.metaKey) return;

    const linkEl = e.target.closest('.url-cell a');
    if (!linkEl) return;

    const { url } = linkEl.dataset;
    if (WEB_ADDRESS.test(url)) {
      cancelPreviewHide();
      showUrlPreview(url, e.clientX, e.clientY);
    }
  });

  document.addEventListener('mouseout', (e) => {
    const linkEl = e.target.closest('.url-cell a');
    if (linkEl) {
      const isOverPreview = previewEl && (previewEl.contains(e.relatedTarget) || isMouseOverPreview);
      if (!isOverPreview) {
        schedulePreviewHide();
      }
    }
  });
}
