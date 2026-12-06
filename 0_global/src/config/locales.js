import { computed, signal } from '@preact/signals';
import { LANGUAGES, STRINGS } from '../generated/locales.js';
import { FALLBACK_LANGUAGE } from './csv.js';

export { FALLBACK_LANGUAGE };
export const AUTO_LANGUAGE = 'auto';
export const language = signal(FALLBACK_LANGUAGE);

const EMPTY_TABLE = { LANGUAGES: [], STRINGS: {} };
const baseStrings = signal(STRINGS);
const baseLanguages = signal(LANGUAGES);
const customTable = signal(EMPTY_TABLE);

export const availableLanguages = computed(() => [...new Set([...baseLanguages.value, ...customTable.value.LANGUAGES])]);

export function addStrings(table) {
  baseStrings.value = { ...baseStrings.value, ...table.STRINGS };
  baseLanguages.value = [...new Set([...baseLanguages.value, ...table.LANGUAGES])];
}

export function setCustomStrings(table) {
  customTable.value = table || EMPTY_TABLE;
}

export function matchLanguage(requested, available) {
  const wanted = String(requested || '').toLowerCase();
  const baseOf = code => code.toLowerCase().split('-')[0];
  return available.find(code => code.toLowerCase() === wanted)
    || available.find(code => baseOf(code) === baseOf(wanted))
    || FALLBACK_LANGUAGE;
}

export function setLanguage(requested) {
  language.value = matchLanguage(requested, availableLanguages.value);
}

export function chooseLanguage(choice, systemLanguage) {
  setLanguage(!choice || choice === AUTO_LANGUAGE ? systemLanguage : choice);
}

export function languageName(code) {
  try {
    return new Intl.DisplayNames([code], { type: 'language' }).of(code) || code;
  } catch {
    return code;
  }
}

export function t(id, params) {
  const lookup = (code) => customTable.value.STRINGS[id]?.[code] || baseStrings.value[id]?.[code];
  const text = lookup(language.value) || lookup(FALLBACK_LANGUAGE) || id;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match));
}
