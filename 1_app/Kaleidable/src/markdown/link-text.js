import { findUrls } from '../environment/url-link.js';

const LONE_URL = /^(?:https?:\/\/|www\.)[^\s<>"`]+$/i;
const WWW_START = /^www\./i;
const IMAGE_URL = /\.(?:gif|jpe?g|tiff?|png|webp|bmp|tga|psd|ai|svg|avif)$/i;
const MARKDOWN_LINK = /\[(?:\\.|[^\]\\])*\]\(((?:https?:\/\/|www\.)(?:[^\s()]|\([^\s()]*\))+)\)/gi;
const WHOLE_LINK = new RegExp(`^${MARKDOWN_LINK.source}$`, 'i');
const TITLE_MARKS = /[\\*_`|<>~[\]]/g;
const BEFORE_RAW = /(?:\]\(|["'<])$/;

export const withScheme = url => (WWW_START.test(url) ? `https://${url}` : url);

export function loneUrl(text) {
  const url = String(text ?? '').trim();
  return LONE_URL.test(url) && URL.canParse(withScheme(url)) ? url : null;
}

export const isImageUrl = url => IMAGE_URL.test(url);

export const keepsRawUrl = textBefore => BEFORE_RAW.test(textBefore);

export const isBlacklisted = (url, sites) => sites.some(site => url.includes(site));

export const hostName = url => new URL(withScheme(url)).hostname;

export function cleanTitle(title, maxLength = 0) {
  const text = String(title ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
  const characters = [...text];
  const shortened = maxLength > 0 && characters.length > maxLength ? `${characters.slice(0, maxLength).join('')}...` : text;
  return shortened.replace(TITLE_MARKS, '\\$&');
}

const isBalanced = url => url.split('(').length === url.split(')').length;

export function markdownLink(label, url) {
  const target = withScheme(url);
  return `[${label}](${isBalanced(target) ? target : `<${target}>`})`;
}

export function linkAt(line, offset) {
  const covers = (from, to) => from <= offset && offset <= to;
  for (const found of line.matchAll(MARKDOWN_LINK)) {
    const to = found.index + found[0].length;
    if (covers(found.index, to)) return { from: found.index, to, url: found[1] };
  }
  for (const url of findUrls(line)) {
    for (let from = line.indexOf(url); from >= 0; from = line.indexOf(url, from + 1)) {
      if (covers(from, from + url.length)) return { from, to: from + url.length, url };
    }
  }
  return null;
}

export function selectedLink(text) {
  const trimmed = text.trim();
  const found = WHOLE_LINK.exec(trimmed);
  const url = found ? found[1] : loneUrl(trimmed);
  if (!url) return null;
  const from = text.indexOf(trimmed);
  return { from, to: from + trimmed.length, url };
}
