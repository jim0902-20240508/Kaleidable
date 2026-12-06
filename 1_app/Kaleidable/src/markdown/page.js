import { useEffect } from 'preact/hooks';
import { html } from '@global/ui/preact.js';
import { t } from '@global/config/locales.js';
import { scrollSettings } from '@global/list/scroll.js';
import { pageMemory } from '@global/paging/pages.js';
import { MarkdownSettingsMenu } from '../filter/markdown-panel.js';
import { lineRulesOf } from '../filter/markdown-rules.js';
import { ViewTab } from '../search/toolbar.js';
import { ViewTabs } from '../views/tabs.js';
import { MarkdownEditor } from './editor.js';
import { headingLine } from './headings-find.js';
import { formatLineRules, hiddenLineRanges } from './line-filter.js';
import { minimalChange } from './table/source.js';

let lastSessionId = 0;

export function createMarkdownSession(initialText, onChange, getPath, { plain = false, delimiter = '', view = null, getNote = () => '' } = {}) {
  let text = initialText;
  let editor = null;
  let snapshot = null;
  let wantedHeading = '';
  function revealHeading(heading) {
    wantedHeading = editor ? '' : heading;
    const line = editor ? headingLine(editor.getText(), heading) : 0;
    if (line) editor.goToLine(line);
  }
  const run = name => Boolean(editor?.run(name));
  const contentNow = () => editor?.getContent() ?? snapshot?.state.doc ?? text;
  function replaceContent(next) {
    const change = minimalChange(0, contentNow().toString(), next);
    if (!change) return;
    if (editor) editor.applyChanges(change);
    else if (snapshot) snapshot = { ...snapshot, state: snapshot.state.update({ changes: change }).state };
    else text = next;
  }
  return {
    id: ++lastSessionId,
    plain,
    delimiter,
    view,
    getNote,
    onChange,
    getPath,
    getSnapshot: () => snapshot,
    getContent: contentNow,
    replaceContent,
    hideLines: ranges => editor?.hideLines(ranges),
    isReady: () => Boolean(editor),
    attach(nextEditor) {
      editor = nextEditor;
      if (wantedHeading) revealHeading(wantedHeading);
    },
    revealHeading,
    remember() {
      if (editor) snapshot = editor.takeSnapshot();
    },
    detach() {
      if (editor) snapshot = { ...editor.takeSnapshot(), scroll: snapshot?.scroll };
      editor = null;
    },
    focus: () => editor?.focus(),
    goToLine: line => editor.goToLine(line),
    applyChanges: changes => editor.applyChanges(changes),
    undo: () => run('undo'),
    redo: () => run('redo'),
  };
}

export function MarkdownPage({ session }) {
  const path = session.getPath();
  const filterKey = session.plain ? '' : formatLineRules(lineRulesOf(path).rules);
  const applyFilter = () => {
    if (!session.plain) session.hideLines(hiddenLineRanges(session.getContent().toString(), lineRulesOf(session.getPath()).rules));
  };
  const rewrite = (text) => {
    session.replaceContent(text);
    applyFilter();
  };
  useEffect(applyFilter, [session, filterKey]);
  const onReady = (editor) => {
    session.attach(editor);
    applyFilter();
    if (document.activeElement === document.body) editor.focus();
  };
  const noted = session.plain && !session.view;
  const tabs = html`<${ViewTabs} key="tabs" />`;
  return html`
    <section class="markdown-page">
      ${session.view?.errors.value.map(message => html`<div key=${message} class="source-error view-error">${message}</div>`)}
      <${MarkdownEditor}
        start=${noted ? html`<${ViewTab} icon="code" text=${t('source.toggle')} note=${session.getNote()} />` : tabs}
        actions=${!session.plain && html`<${MarkdownSettingsMenu} path=${path} getText=${() => session.getContent().toString()} onRewrite=${rewrite} />`}
        plain=${session.plain}
        delimiter=${session.delimiter}
        getText=${() => session.getContent().toString()}
        getPath=${session.getPath}
        snapshot=${session.getSnapshot()}
        cursorAtEnd=${false}
        paged=${scrollSettings.value.paged && !session.plain}
        firstLine=${pageMemory.read(session.getPath()) + 1}
        onPage=${line => pageMemory.store(session.getPath(), line - 1)}
        onReady=${onReady}
        onChange=${session.onChange}
        onError=${() => {}}
        onRemove=${session.detach}
      />
    </section>
  `;
}
