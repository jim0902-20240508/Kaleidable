const URL_PATTERN = /https?:\/\/[^\s<>"`，。、；！？「」『』（）【】]+/gi;
const TRAILING_MARKS = /[.,;:!?'*_~|\]}]+$/;
const RELEASE_EVENTS = ['pointerup', 'pointercancel', 'contextmenu', 'dragend', 'blur'];

function trimUrl(text) {
  let url = text;
  let previous;
  do {
    previous = url;
    url = url.replace(TRAILING_MARKS, '');
    if (url.endsWith(')') && url.split(')').length > url.split('(').length) url = url.slice(0, -1);
  } while (url !== previous);
  return url;
}

export function findUrls(text) {
  const urls = [...text.matchAll(URL_PATTERN)].map(([url]) => trimUrl(url.split('](')[0]));
  return [...new Set(urls)].filter(url => URL.canParse(url));
}

export function exposeLinkAddress(event) {
  const link = event.target.closest('a[data-url]');
  if (!link) return;
  const released = new AbortController();
  link.href = link.dataset.url;
  const conceal = (releaseEvent) => {
    if (releaseEvent.type === 'blur' && releaseEvent.target !== window) return;
    released.abort();
    setTimeout(() => link.removeAttribute('href'));
  };
  RELEASE_EVENTS.forEach(name => window.addEventListener(name, conceal, { capture: true, signal: released.signal }));
}
