import { signal } from '@preact/signals';
import { t } from '@global/config/locales.js';
import { materialTheme } from '@global/workspace/icon-theme.js';

export const PLAIN_TEMPLATE = 'plain';
export const formats = signal([]);

export const translated = (id, fallback) => {
  const text = t(id);
  return text === id ? fallback : text;
};

export const formatInfo = format => formats.value.find(item => item.id === format);
export const extensionOfFormat = format => formatInfo(format)?.extension || '';
export const formatName = format => translated(`format.${format}`, format.toUpperCase());

export const formatLabel = (format, templateId) => (templateId && templateId !== PLAIN_TEMPLATE
  ? t('convert.with_template', { format: formatName(format), template: t(`template.${templateId}`) })
  : formatName(format));

export const formatIconUrl = (format, extension = extensionOfFormat(format)) => materialTheme.fileIcon(`file.${extension}`);
