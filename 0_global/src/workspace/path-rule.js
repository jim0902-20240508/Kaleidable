const DEFAULT_PATH_RULE = { caseSensitive: false, backslashSeparator: true, confirmed: false };
const URL_PATH = /^[a-z][a-z\d+.-]+:\/\//i;
let pathRule = DEFAULT_PATH_RULE;

export const pathsCaseSensitive = () => pathRule.caseSensitive;
export const pathRuleConfirmed = () => pathRule.confirmed;
export const setPathRule = (rule) => { pathRule = { ...DEFAULT_PATH_RULE, ...rule }; };
export const slashPath = path => (pathRule.backslashSeparator && !URL_PATH.test(path ?? '') ? String(path ?? '').replace(/\\/g, '/') : path);
export const pathKey = (path) => {
  const unified = pathRule.backslashSeparator ? path.replace(/\\/g, '/') : path;
  const trimmed = unified.replace(/\/+$/, '');
  return pathRule.caseSensitive ? trimmed : trimmed.toLowerCase();
};
