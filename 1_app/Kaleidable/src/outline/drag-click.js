const SAFETY_LIMIT = 80;
const GLOBAL_COOLDOWN_MS = 40;
const PER_TARGET_COOLDOWN_MS = 100;

function getTarget(el, container, selector) {
  if (!container || !container.contains(el)) return null;
  let cur = el;
  while (cur && cur !== container) {
    if (cur.matches && cur.matches(selector)) return cur;
    cur = cur.parentElement;
  }
  return null;
}

function triggerClick(el) {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

export function enableDragClick(container, selector, { isEnabled = () => true } = {}) {
  let _isDragging = false;
  let _blockNextClick = false;
  let _lastTarget = null;
  let _targetLastTimestamps = new Map();
  let _clickCount = 0;
  let _lastTriggerTime = 0;

  const clearSession = () => {
    _isDragging = false;
    _lastTarget = null;
    _targetLastTimestamps.clear();
    _clickCount = 0;
    _lastTriggerTime = 0;
  };

  const startDrag = (el) => {
    clearSession();
    _isDragging = true;
    _clickCount = 1;
    _lastTriggerTime = Date.now();
    _lastTarget = el;
    triggerClick(el);
  };

  const blockNaturalClick = (e) => {
    if (e.isTrusted && (_isDragging || _blockNextClick)) {
      e.stopPropagation();
      e.preventDefault();
      _blockNextClick = false;
    }
  };
  container.addEventListener('click', blockNaturalClick, true);

  const onPointerDown = (e) => {
    if (e.button !== 0 || !isEnabled()) return;
    const target = getTarget(e.target, container, selector);
    if (!target) return;
    e.preventDefault();
    startDrag(target);

    const onPointerMove = (moveEvent) => {
      if (!_isDragging) return;
      if (_clickCount >= SAFETY_LIMIT) {
        clearSession();
        return;
      }

      const now = Date.now();
      if (now - _lastTriggerTime < GLOBAL_COOLDOWN_MS) return;

      const el = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
      const target = getTarget(el, container, selector);
      if (!target) return;

      if (target === _lastTarget) return;
      const lastTs = _targetLastTimestamps.get(target);
      if (lastTs && now - lastTs < PER_TARGET_COOLDOWN_MS) return;
      _targetLastTimestamps.set(target, now);

      _lastTarget = target;
      _clickCount++;
      _lastTriggerTime = now;
      triggerClick(target);
    };

    const endDrag = () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointercancel', onPointerCancel);
      _blockNextClick = true;
      clearSession();
      setTimeout(() => { _blockNextClick = false; }, 150);
    };

    const onPointerUp = endDrag;
    const onPointerCancel = endDrag;

    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerCancel);
  };

  document.addEventListener('pointerdown', onPointerDown);

  const onKeyDown = (e) => {
    if (e.key === 'Escape' && _isDragging) clearSession();
  };
  document.addEventListener('keydown', onKeyDown);

  return {
    disable() {
      container.removeEventListener('click', blockNaturalClick, true);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      clearSession();
    }
  };
}
