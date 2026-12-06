export const HIERARCHY_LEVELS = 9;

export const hierarchyVar = (prop, level) => `var(--hierarchy-${prop}-${level})`;

export function generateHierarchyCss(levels = HIERARCHY_LEVELS) {
  const headingRules = Array.from({ length: levels }, (_, i) => `
h${i + 1} {
  --hierarchy-color: ${hierarchyVar('color', i + 1)};
  --hierarchy-size: ${hierarchyVar('size', i + 1)};
  --hierarchy-indent: ${hierarchyVar('indent', i + 1)};
}`).join('');

  let childrenSelector = '.tree-children';
  const childrenRules = Array.from({ length: levels }, (_, i) => {
    const rule = `${childrenSelector}::before { background: ${hierarchyVar('color', i + 1)}; }`;
    childrenSelector += ' .tree-children';
    return rule;
  }).join('\n');

  return `
:is(h1, h2, h3, h4, h5, h6, h7, h8, h9) {
  display: block;
  font-weight: 600;
  line-height: 1.3;
  margin: 0;
  color: var(--hierarchy-color);
  font-size: var(--hierarchy-size);
  padding-left: var(--hierarchy-indent);
}
${headingRules}
${childrenRules}
`;
}

export function applyHierarchyStyles(levels = HIERARCHY_LEVELS) {
  if (typeof document === 'undefined') return;
  const styleId = 'global-hierarchy-styles';
  let styleEl = document.getElementById(styleId);
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = styleId;
    (document.head || document.documentElement).appendChild(styleEl);
  }
  styleEl.textContent = generateHierarchyCss(levels);
}
