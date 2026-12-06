import { t } from '@global/config/locales.js';
import { matchesHotkey } from '@global/config/hotkeys.js';
import { showCopyToast } from '../environment/dom.js';
import { registerCommands } from '../environment/commands.js';

export class UndoManager {
  constructor(maxSize = 100, onChange = null) {
    this.undoStack = [];
    this.redoStack = [];
    this.maxSize = maxSize;
    this.isExecuting = false;
    this.onChange = onChange;
  }

  pushCommand(command) {
    if (this.isExecuting) return;
    this.undoStack.push(command);
    if (this.undoStack.length > this.maxSize) this.undoStack.shift();
    this.redoStack = [];
    this.onChange?.();
  }

  run(from, to, method) {
    if (from.length === 0) return false;
    this.isExecuting = true;
    try {
      const command = from.pop();
      command[method]();
      to.push(command);
      this.onChange?.();
      return true;
    } finally {
      this.isExecuting = false;
    }
  }

  undo() {
    return this.run(this.undoStack, this.redoStack, 'undo');
  }

  redo() {
    return this.run(this.redoStack, this.undoStack, 'execute');
  }

  clear() {
    this.undoStack = [];
    this.redoStack = [];
  }
}

let activeUndoManager = new UndoManager(100);

export function setActiveUndoManager(manager) {
  activeUndoManager = manager;
}

export const globalUndoManager = {
  pushCommand: command => activeUndoManager.pushCommand(command),
  undo: () => activeUndoManager.undo(),
  redo: () => activeUndoManager.redo(),
  clear: () => activeUndoManager.clear(),
};

const isTextInput = element => !!element && (['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName) || element.isContentEditable);

const undoWithToast = () => showCopyToast(globalUndoManager.undo() ? t('edit.undone') : t('edit.nothing_to_undo'));
const redoWithToast = () => showCopyToast(globalUndoManager.redo() ? t('edit.redone') : t('edit.nothing_to_redo'));

function bindUndoShortcuts() {
  window.addEventListener('keydown', (event) => {
    if (isTextInput(document.activeElement)) return;
    if (matchesHotkey(event, 'edit.undo')) {
      event.preventDefault();
      undoWithToast();
    } else if (matchesHotkey(event, 'edit.redo')) {
      event.preventDefault();
      redoWithToast();
    }
  }, true);
}

export function init() {
  registerCommands({
    'edit.undo': { icon: 'undo2', label: 'edit.undo', run: undoWithToast },
    'edit.redo': { icon: 'redo2', label: 'edit.redo', run: redoWithToast },
  });
  bindUndoShortcuts();
}
