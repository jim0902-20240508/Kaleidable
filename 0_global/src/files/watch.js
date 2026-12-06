export function watchChanges(check, interval) {
  if (!(interval > 0)) return () => {};
  let running = false;
  const run = async () => {
    if (running || document.hidden) return;
    running = true;
    try {
      await check();
    } catch {}
    running = false;
  };
  const timer = setInterval(run, interval);
  window.addEventListener('focus', run);
  document.addEventListener('visibilitychange', run);
  return () => {
    clearInterval(timer);
    window.removeEventListener('focus', run);
    document.removeEventListener('visibilitychange', run);
  };
}
