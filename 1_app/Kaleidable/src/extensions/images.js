import { Facet } from '@codemirror/state';
import { Decoration, WidgetType } from '@codemirror/view';
import { foldableSyntaxFacet } from '@prosemark/core';

const IMAGE_SUFFIX = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
const IMAGE_ALT = /^!\[([^\]]*)\]/;
const SIZE = /^(\d+)(?:x\d+)?$/;

export const resources = Facet.define({ combine: values => values[0] ?? null });

export const isImageTarget = target => IMAGE_SUFFIX.test(target);

class ImageWidget extends WidgetType {
  constructor(target, alt, width) {
    super();
    this.target = target;
    this.alt = alt;
    this.width = width;
  }

  eq(other) {
    return this.target === other.target && this.alt === other.alt && this.width === other.width;
  }

  toDOM(view) {
    const image = document.createElement('img');
    image.className = 'md-image';
    image.alt = this.alt || this.target;
    if (this.width) image.width = this.width;
    const measure = () => view.requestMeasure();
    image.addEventListener('load', measure);
    image.addEventListener('error', () => {
      image.classList.add('missing');
      measure();
    });
    view.state.facet(resources)?.loadImage(this.target).then(
      (url) => { image.src = url; },
      (error) => {
        image.classList.add('missing');
        image.title = error.message;
        measure();
      },
    );
    return image;
  }

  ignoreEvent() {
    return false;
  }
}

export function imageDecoration(from, to, target, label) {
  const width = SIZE.exec(label.trim())?.[1];
  return Decoration.replace({ widget: new ImageWidget(target, width ? '' : label, width ? Number(width) : null) }).range(from, to);
}

function decodeTarget(raw) {
  const target = raw.replace(/^<|>$/g, '');
  try {
    return decodeURI(target);
  } catch {
    return target;
  }
}

function decorateImage(state, { node }) {
  const url = node.getChild('URL');
  if (!url) return [];
  const target = decodeTarget(state.sliceDoc(url.from, url.to));
  const alt = IMAGE_ALT.exec(state.sliceDoc(node.from, node.to))?.[1] ?? '';
  const size = alt.includes('|') ? alt.slice(alt.lastIndexOf('|') + 1) : alt;
  return [imageDecoration(node.from, node.to, target, SIZE.test(size.trim()) ? size : alt)];
}

export const imageExtension = foldableSyntaxFacet.of({
  nodePath: 'Image',
  buildDecorations: decorateImage,
});
