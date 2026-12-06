import { useEffect, useRef } from 'preact/hooks';

export function useDismiss(open, { isInside, onDismiss, viewport = false }) {
  const latest = useRef({ isInside, onDismiss });
  latest.current = { isInside, onDismiss };
  useEffect(() => {
    if (!open) return undefined;
    const dismiss = () => latest.current.onDismiss();
    const dismissOutside = (event) => {
      if (!latest.current.isInside(event.composedPath())) dismiss();
    };
    const dismissOnWindowBlur = (event) => {
      if (event.target === window) dismiss();
    };
    const listeners = [
      ['pointerdown', dismissOutside],
      ...(viewport ? [['scroll', dismissOutside], ['blur', dismissOnWindowBlur], ['resize', dismiss]] : [])
    ];
    listeners.forEach(([name, listener]) => window.addEventListener(name, listener, true));
    return () => listeners.forEach(([name, listener]) => window.removeEventListener(name, listener, true));
  }, [open, viewport]);
}
