import { applyGlobalConfigToCssVars, applyTooltipConfig } from './config/settings.js';
import { applyHierarchyStyles } from './ui/hierarchy.js';
import { applyTooltipStyles, attachTooltip } from './overlay/tooltip.js';

applyGlobalConfigToCssVars();
applyHierarchyStyles();

applyTooltipConfig();
applyTooltipStyles();

const plainButton = document.getElementById('btn-plain');
if (plainButton) {
  attachTooltip(plainButton, '這是一般提示框的內容');
}

const richButton = document.getElementById('btn-rich');
if (richButton) {
  attachTooltip(richButton, () => {
    const wrapper = document.createElement('div');

    const label = document.createElement('div');
    label.className = 'global-tooltip-label';
    label.textContent = '定義';
    wrapper.appendChild(label);

    const content = document.createElement('div');
    content.textContent = '提示框可顯示多段落內容。';
    wrapper.appendChild(content);

    const example = document.createElement('div');
    example.className = 'global-tooltip-example';

    const exampleLabel = document.createElement('div');
    exampleLabel.className = 'global-tooltip-label';
    exampleLabel.textContent = '舉例';
    example.appendChild(exampleLabel);

    const exampleContent = document.createElement('div');
    exampleContent.textContent = '例如：將滑鼠移至按鈕上即可顯示提示框。';
    example.appendChild(exampleContent);

    wrapper.appendChild(example);
    return wrapper;
  });
}
