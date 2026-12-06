import { h, render } from 'preact';
import htm from 'htm';

export const html = htm.bind(h);

export function mount(Component, el, props = {}) {
  render(h(Component, props), el);
  return () => render(null, el);
}
