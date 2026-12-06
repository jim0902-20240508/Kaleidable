import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Tag, styleTags, tags } from '@lezer/highlight';
import { markdownTags } from '@prosemark/core';

const tableMark = Tag.define();

const CLASS_TAGS = {
  'md-heading-mark': markdownTags.headerMark,
  'md-strong': tags.strong,
  'md-emphasis': tags.emphasis,
  'md-strikethrough': tags.strikethrough,
  'md-mark': tags.meta,
  'md-table-mark': tableMark,
  'md-list-mark': markdownTags.listMark,
  'md-escape-mark': markdownTags.escapeMark,
  'md-url': markdownTags.linkURL,
  'md-link': tags.link,
  'code-keyword': tags.keyword,
  'code-atom': [tags.atom, tags.bool, tags.url, tags.contentSeparator, tags.labelName],
  'code-literal': [tags.literal, tags.inserted],
  'code-string': [tags.string, tags.deleted],
  'code-regexp': [tags.regexp, tags.escape, tags.special(tags.string)],
  'code-variable-definition': tags.definition(tags.variableName),
  'code-local-variable': tags.local(tags.variableName),
  'code-type': [tags.typeName, tags.namespace],
  'code-class-name': tags.className,
  'code-special-variable': [tags.special(tags.variableName), tags.macroName],
  'code-property-definition': tags.definition(tags.propertyName),
  'code-comment': tags.comment,
  'code-invalid': tags.invalid,
};

export const tableMarkSyntax = { props: [styleTags({ TableDelimiter: tableMark })] };

export const markdownHighlight = syntaxHighlighting(HighlightStyle.define(Object.entries(CLASS_TAGS).map(([name, tag]) => ({ tag, class: name }))));
