import { computed, signal } from '@preact/signals';

export const tabs = signal([]);
export const activeId = signal(null);
export const activePath = computed(() => tabs.value.find(tab => tab.id === activeId.value)?.path || '');
export const documentHost = { openPath: null, flushView: null, refreshView: null };
