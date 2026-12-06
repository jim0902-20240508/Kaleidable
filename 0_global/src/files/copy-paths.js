import { t } from '../config/locales.js';
import { copyText } from '../overlay/toast.js';
import { slashPath } from '../workspace/path-rule.js';

export async function copyPaths(paths, notify) {
  if (paths.length === 0) return;
  const copied = await copyText(paths.map(slashPath).join('\n'));
  notify(copied ? t('tree.path_copied', { count: paths.length }) : t('outline.copy_failed'));
}
