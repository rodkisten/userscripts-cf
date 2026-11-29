import { StateEffect } from '@codemirror/state';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { tags } from '@lezer/highlight';
export const customHighlightStyle = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.keyword, tags.modifier], color: '#c792ea' },
    { tag: [tags.variableName, tags.name], color: '#eeffff' },
    { tag: [tags.definition(tags.variableName), tags.function(tags.variableName)], color: 'var(--accent)' },
    { tag: [tags.string, tags.special(tags.string)], color: '#c3e88d' },
    { tag: [tags.number, tags.bool, tags.null, tags.atom], color: '#f78c6c' },
    { tag: [tags.comment, tags.lineComment, tags.blockComment], color: '#8996a3', fontStyle: 'italic' },
    { tag: [tags.tagName, tags.typeName, tags.className], color: '#f07178' },
    { tag: [tags.attributeName, tags.propertyName], color: 'var(--yellow)' },
    { tag: [tags.operator, tags.punctuation], color: 'var(--text)' },
    { tag: tags.invalid, color: 'var(--red)', textDecoration: 'underline' },
  ]),
  { fallback: false }
);

export function getLanguageExtension(lang) {
  switch (lang) {
    case 'html':
      return html();
    case 'javascript':
      return javascript({ jsx: true });
    case 'typescript':
      return javascript({ typescript: true, jsx: true });
    case 'css':
      return css();
    case 'json':
      return json();
    case 'markdown':
      return markdown();
    default:
      return [];
  }
}

export const refreshDecorationEffect = StateEffect.define();
export const searchRefreshEffect = StateEffect.define();

