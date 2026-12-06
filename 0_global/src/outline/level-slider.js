import { useEffect, useRef } from 'preact/hooks';
import { html } from '../ui/preact.js';
import { hierarchyVar } from '../ui/hierarchy.js';

const LEVEL_COUNT = 9;
const GROUP_SIZE = 3;
const GROUP_GRADIENTS = {
  1: 'linear-gradient(to right, var(--red), var(--orange), var(--yellow))',
  2: 'linear-gradient(to right, var(--green), var(--lightblue), var(--blue))',
  3: 'linear-gradient(to right, var(--pink), var(--lightorange), var(--lightyellow))',
};
const GROUPS = [1, 2, 3].map((group) => ({
  group,
  levels: Array.from({ length: GROUP_SIZE }, (_, i) => (group - 1) * GROUP_SIZE + i + 1),
}));

function railFillPercent(group, level) {
  const startLevel = (group - 1) * GROUP_SIZE + 1;
  if (level >= startLevel + 2) return 100;
  if (level <= startLevel) return 0;
  return ((level - startLevel) / 2) * 100;
}

function useResponsiveGaps(containerRef) {
  useEffect(() => {
    const container = containerRef.current;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width <= 0) return;
      const innerGap = Math.max(2, (width - 120) / 8.4);
      container.style.setProperty('--slider-gap-inner', `${innerGap}px`);
      container.style.setProperty('--slider-gap-outer', `${innerGap * 1.2}px`);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);
}

export function LevelSlider({ level, onDotClick, onLevelChange, onDragEnd }) {
  const containerRef = useRef(null);
  const firstDotRef = useRef(null);
  const lastDotRef = useRef(null);
  useResponsiveGaps(containerRef);

  const levelAt = (clientX) => {
    const first = firstDotRef.current.getBoundingClientRect();
    const last = lastDotRef.current.getBoundingClientRect();
    const start = first.left + first.width / 2;
    const end = last.left + last.width / 2;
    const ratio = Math.max(0, Math.min(1, (clientX - start) / (end - start)));
    return Math.round(ratio * (LEVEL_COUNT - 1)) + 1;
  };

  const startDrag = (event, moveType, endType, readX) => {
    let lastLevel = levelAt(readX(event));
    onLevelChange(lastLevel);
    const onMove = (moveEvent) => {
      lastLevel = levelAt(readX(moveEvent));
      onLevelChange(lastLevel);
    };
    const onEnd = () => {
      document.removeEventListener(moveType, onMove);
      document.removeEventListener(endType, onEnd);
      onDragEnd(lastLevel);
    };
    document.addEventListener(moveType, onMove);
    document.addEventListener(endType, onEnd);
  };

  const dotRef = (lvl) => (lvl === 1 ? firstDotRef : lvl === LEVEL_COUNT ? lastDotRef : undefined);

  return html`
    <div
      class="level-slider"
      ref=${containerRef}
      onDragStart=${(e) => e.preventDefault()}
      onSelectStart=${(e) => e.preventDefault()}
      onMouseDown=${(e) => startDrag(e, 'mousemove', 'mouseup', (ev) => ev.clientX)}
      onTouchStart=${(e) => startDrag(e, 'touchmove', 'touchend', (ev) => ev.touches[0]?.clientX ?? 0)}
    >
      <div class="level-slider-dots">
        ${GROUPS.map(({ group, levels }) => {
          const fill = railFillPercent(group, level);
          return html`
            <div class="level-slider-group" data-group=${group} key=${group}>
              <div class="level-slider-rail">
                <div
                  class="level-slider-rail-fill"
                  style=${{ width: `${fill}%`, background: fill > 0 ? GROUP_GRADIENTS[group] : 'transparent' }}
                ></div>
              </div>
              ${levels.map((lvl) => html`
                <div
                  key=${lvl}
                  ref=${dotRef(lvl)}
                  class=${`level-slider-dot${lvl <= level ? ' active' : ''}`}
                  data-hierarchy=${lvl}
                  style=${{ '--hierarchy-color': hierarchyVar('color', lvl) }}
                  onClick=${(e) => {
                    e.stopPropagation();
                    onDotClick(lvl);
                  }}
                ></div>
              `)}
            </div>
          `;
        })}
      </div>
    </div>
  `;
}
