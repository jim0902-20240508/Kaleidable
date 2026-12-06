import { useEffect, useRef } from 'preact/hooks';
import {
  attachTooltip as globalAttachTooltip,
  getActiveTooltipTarget,
  hideTooltip,
  getTooltipConfig,
} from '@global/overlay/tooltip.js';
import { applyTooltipConfig as globalApplyTooltipConfig } from '@global/config/settings.js';
import { renderMarkdown } from '../markdown/render.js';
import { exposeLinkAddress } from './url-link.js';

export { getTooltipConfig };

export function initTooltip() {
  globalApplyTooltipConfig();
}

function buildContent({ label, text, markdown, singleLine, errors = [] }) {
  const wrapper = document.createElement('div');
  if (label) {
    const labelEl = document.createElement('div');
    labelEl.className = 'global-tooltip-label';
    labelEl.textContent = label;
    wrapper.appendChild(labelEl);
  }
  errors.forEach((message) => {
    const errorEl = document.createElement('div');
    errorEl.className = 'cell-tooltip-error';
    errorEl.textContent = message;
    wrapper.appendChild(errorEl);
  });
  if (!text) return wrapper;
  const body = document.createElement('div');
  if (singleLine) body.className = 'cell-tooltip-line';
  if (markdown) {
    body.className = 'cell-tooltip-markdown';
    body.innerHTML = renderMarkdown(text);
    body.addEventListener('pointerdown', exposeLinkAddress);
  } else body.textContent = text;
  wrapper.appendChild(body);
  return wrapper;
}

const attachedTargets = new WeakSet();

export function attachContentTooltip(target, getData, options = {}) {
  if (attachedTargets.has(target)) return;
  attachedTargets.add(target);
  globalAttachTooltip(target, () => {
    const data = getData();
    return data ? buildContent(data) : null;
  }, options);
}

export function hideDetachedTooltip() {
  const target = getActiveTooltipTarget();
  if (target && !target.isConnected) hideTooltip();
}

export function useContentTooltip(getData, options = {}) {
  const ref = useRef(null);
  const dataRef = useRef(getData);
  dataRef.current = getData;
  useEffect(() => {
    const target = ref.current;
    if (!target) return undefined;
    globalAttachTooltip(target, () => {
      const data = dataRef.current();
      return data ? buildContent(data) : null;
    }, options);
    return () => {
      if (getActiveTooltipTarget() === target) hideTooltip();
    };
  }, []);
  return ref;
}
