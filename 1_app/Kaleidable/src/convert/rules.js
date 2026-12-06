import { signal } from '@preact/signals';

export const conversionRules = signal([]);

export function initConversions(rules) {
  conversionRules.value = rules || [];
}
