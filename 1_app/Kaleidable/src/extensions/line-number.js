import { GutterMarker } from '@codemirror/view';

export class LineNumber extends GutterMarker {
  constructor(number) {
    super();
    this.number = number;
  }

  eq(other) {
    return this.number === other.number;
  }

  toDOM() {
    return document.createTextNode(String(this.number));
  }
}
