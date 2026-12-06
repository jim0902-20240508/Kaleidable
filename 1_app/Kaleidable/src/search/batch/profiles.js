import { computed, signal } from '@preact/signals';
import { createRuleFile } from '../../config/rule-file.js';
import { groupProfiles, profileId } from './rules.js';

const PROFILE_KEY = 'kaleidable_replace_profile';
const COLUMNS = [
  { name: 'category', type: 'category' },
  { name: 'profile', type: 'text' },
  { name: 'type', type: 'select', options: ['text', 'regex'] },
  { name: 'search', type: 'longtext' },
  { name: 'replace', type: 'longtext' },
  { name: 'enabled', type: 'text' },
  { name: 'hotkey', type: 'text' },
];

const formatRow = rule => [rule.category, rule.profile, rule.type, rule.search, rule.replace, rule.enabled === false ? '0' : '', rule.hotkey ?? ''];
const replacements = createRuleFile({ kind: 'replacements', fields: COLUMNS, formatRow });

function readChoice() {
  try {
    return localStorage.getItem(PROFILE_KEY) || '';
  } catch {
    return '';
  }
}

const chosenId = signal(readChoice());
const inFileOrder = (rules, files) => [...rules].sort((a, b) => files.indexOf(a.source) - files.indexOf(b.source));

export const initReplacements = replacements.init;
export const ruleFile = {
  files: replacements.files,
  file: replacements.file,
  error: replacements.saveError,
  choose: replacements.chooseFile,
};
const list = computed(() => groupProfiles(inFileOrder(replacements.rules.value, replacements.files.value)));
const active = computed(() => list.value.find(({ id }) => id === chosenId.value) ?? list.value[0] ?? null);
const canEdit = profile => Boolean(profile && ruleFile.file.value) && profile.source === ruleFile.file.value;

function choose(id) {
  chosenId.value = id;
  try {
    localStorage.setItem(PROFILE_KEY, id);
  } catch {}
}

export const newRule = ({ rules: [{ category, profile }] }) => ({ category, profile, type: 'text', search: '', replace: '', enabled: true });

export function replaceProfileRules(rules, id, next) {
  const index = rules.findIndex(rule => profileId(rule) === id);
  if (index < 0) return rules;
  const isOther = rule => profileId(rule) !== id;
  return [...rules.slice(0, index).filter(isOther), ...next, ...rules.slice(index).filter(isOther)];
}

const withHotkey = (rules, hotkey) => rules.map((rule, index) => ({ ...rule, hotkey: index === 0 ? hotkey : '' }));

function update(profile, rules, hotkey = profile?.hotkey ?? '') {
  if (!canEdit(profile)) return;
  const next = withHotkey(rules.length > 0 ? rules : [newRule(profile)], hotkey);
  replacements.setEditable(replaceProfileRules(replacements.editable.value, profile.id, next));
}

export const ruleGroups = {
  list, // 清單｜依檔案順序排列，名稱相同時採用最上方的檔案
  active, // 目前選擇｜上次選的已不存在時為第一組，都沒有時為 null
  choose, // 切換｜記在 localStorage
  canEdit, // 判斷可編輯｜屬於目前選擇的檔案時成立
  update, // 修改｜延遲存檔；全部刪除時保留一條空白的，避免整組消失
  setHotkey: (profile, hotkey) => update(profile, profile.rules, hotkey),
};
