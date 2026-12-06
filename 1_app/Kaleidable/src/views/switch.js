import { flushSourceEdits, sourceMode, toggleSourceMode } from '../source/source-view.js';
import { clearSelection } from '../range/select.js';
import { cellEdit } from '../edit/cell.js';
import { documentHost } from '../tabs/active.js';
import { baseKind } from '../tabs/projection.js';
import { removeView, setActiveView } from './state.js';

async function leaveCurrentView() {
  cellEdit.commit();
  if (flushSourceEdits() === false || !(await documentHost.flushView())) return false;
  if (sourceMode.peek()) toggleSourceMode();
  clearSelection();
  return true;
}

export async function showView(id) {
  if (!(await leaveCurrentView())) return;
  setActiveView(id);
  documentHost.refreshView();
}

export async function closeViewTab(id) {
  if (!(await leaveCurrentView())) return;
  removeView(id);
  documentHost.refreshView();
}

export async function showGridSource() {
  if (!(await leaveCurrentView())) return;
  setActiveView(baseKind.peek() === 'text' ? 'csv' : '');
  documentHost.refreshView();
  toggleSourceMode();
}
