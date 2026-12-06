function readWidth(storageKey) {
  try {
    return Number(localStorage.getItem(storageKey)) || 0;
  } catch {
    return 0;
  }
}

function storeWidth(storageKey, width) {
  try {
    localStorage.setItem(storageKey, String(width));
  } catch {}
}

export function attachHorizontalResize(handleEl, targetEl, options = {}) {
  const min = options.min != null ? options.min : 120;
  const max = options.max != null ? options.max : 600;
  const sign = options.reverse ? -1 : 1;
  let active = false;
  let rafId = null;
  let startX = 0;
  let startWidth = 0;
  let savedTransition = '';
  let draggedWidth = null;

  const clampWidth = width => Math.max(min, Math.min(max, width));
  const initialWidth = (options.storageKey && readWidth(options.storageKey)) || options.defaultWidth;
  if (initialWidth > 0) targetEl.style.width = `${clampWidth(initialWidth)}px`;

  const onMove = (e) => {
    if (!active) return;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    draggedWidth = clampWidth(startWidth + (clientX - startX) * sign);
    if (rafId != null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      targetEl.style.width = `${draggedWidth}px`;
    });
  };

  const end = () => {
    if (!active) return;
    active = false;
    if (rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (draggedWidth !== null) {
      targetEl.style.width = `${draggedWidth}px`;
      if (options.storageKey) storeWidth(options.storageKey, draggedWidth);
    }
    targetEl.style.transition = savedTransition;
    handleEl.classList.remove('dragging');
    document.body.classList.remove('resizing');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', end);
    document.removeEventListener('pointercancel', end);
  };

  handleEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    active = true;
    startX = e.clientX;
    startWidth = targetEl.offsetWidth;
    draggedWidth = null;
    savedTransition = targetEl.style.transition;
    targetEl.style.transition = 'none';
    handleEl.classList.add('dragging');
    document.body.classList.add('resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
  });
}
