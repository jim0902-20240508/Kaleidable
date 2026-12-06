import { createRuleFile } from '../config/rule-file.js';
import { formatRow } from '../filter/settings.js';

const FORMAT_FIELDS = ['file', 'name', 'columns', 'types', 'condition', 'fg', 'bg', 'tag_fg', 'tag_bg', 'enabled'];

const formats = createRuleFile({ kind: 'formats', fields: FORMAT_FIELDS, formatRow });

export const formatRules = formats.rules;
export const formatsFile = formats.file;
export const formatsFiles = formats.files;
export const chooseFormatsFile = formats.chooseFile;
export const formatsSaveError = formats.saveError;
export const editableRules = formats.editable;
export const otherRules = formats.others;
export const initFormats = formats.init;
export const setEditableRules = formats.setEditable;
export { joinNames, splitNames } from '../filter/settings.js';
