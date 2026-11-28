import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { EditorState, Compartment, StateEffect } from '@codemirror/state';
import { EditorView, lineNumbers, highlightActiveLineGutter, highlightSpecialChars, drawSelection, highlightActiveLine, keymap, ViewPlugin, Decoration } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { foldGutter, foldKeymap, foldAll, unfoldAll, bracketMatching, indentOnInput, HighlightStyle, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { tags } from '@lezer/highlight';
import { Virtualizer, observeElementRect, observeElementOffset, elementScroll } from '@tanstack/virtual-core';

// ============================================================================
// CONSTANTS & PURE HELPERS (Functional Core)
// ============================================================================

const ROOT_ID = '__root__';
const LIMITS = { files: 80, depth: 3, bytes: 2500000, timeout: 16000, concurrent: 4 };
const PRETTIER_BASE = 'https://unpkg.com/prettier@3.6.2';
const EXT_FOR = {
  javascript: 'js',
  typescript: 'ts',
  html: 'html',
  css: 'css',
  json: 'json',
  markdown: 'md',
  text: 'txt',
};

const prettierLoads = new Map();

function loadScript(url) {
  if (!prettierLoads.has(url)) {
    prettierLoads.set(
      url,
      new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = url;
        script.async = true;
        script.onload = resolve;
        script.onerror = () => reject(new Error(`Falha no carregamento de ${url}`));
        document.head.appendChild(script);
      })
    );
  }
  return prettierLoads.get(url);
}

function decodeBase64Utf8(value) {
  const cleaned = value.replace(/ /g, '+').replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!cleaned || cleaned.length % 4 === 1) throw new Error('Base64 inválido');
  const binary = atob(cleaned.padEnd(Math.ceil(cleaned.length / 4) * 4, '='));
  return new TextDecoder('utf-8', { fatal: true }).decode(
    Uint8Array.from(binary, (char) => char.charCodeAt(0))
  );
}

function encodeBase64UrlUtf8(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function parseHash() {
  const raw = window.location.hash.slice(1);
  if (!raw) return null;
  const isParams = /^(?:code|b64|base64|url|lang|base|name)=/i.test(raw) || /&(?:code|b64|base64|url)=/i.test(raw);
  const params = isParams ? new URLSearchParams(raw) : null;
  const value = params ? params.get('code') ?? params.get('b64') ?? params.get('base64') : decodeURIComponent(raw);
  const url = params?.get('url') || '';
  return {
    code: value ? decodeBase64Utf8(value) : null,
    url,
    lang: params?.get('lang') || 'auto',
    name: params?.get('name') || '',
    base: params?.get('base') || new URL(window.location.href).searchParams.get('base') || '',
  };
}

function detectLanguage(code) {
  const trimmed = code.trim();
  if (!trimmed) return 'text';
  if (/^(?:<!doctype|<html\b|<(?:head|body|script|style|div|section|main|svg|button|p|span)\b)/i.test(trimmed)) return 'html';
  if (/^\s*[\[{]/.test(trimmed)) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {}
  }
  if (/^(?:#{1,6}\s|```|>\s|\*\s|-\s\[.)/m.test(trimmed)) return 'markdown';
  if (/^\s*(?:@media\b|:root\b|[.#]?[\w-]+\s*\{)/.test(trimmed) && /:\s*[^;]+;/.test(trimmed)) return 'css';
  if (/\b(?:interface\s+\w+|type\s+\w+\s*=)/.test(trimmed)) return 'typescript';
  return 'javascript';
}

function langFromName(name, fallback = 'auto') {
  const path = name.toLowerCase().split(/[?#]/)[0];
  if (/\.html?$/.test(path)) return 'html';
  if (/\.tsx?$/.test(path)) return 'typescript';
  if (/\.(js|mjs|cjs|jsx)$/.test(path)) return 'javascript';
  if (/\.css$/.test(path)) return 'css';
  if (/\.json$/.test(path)) return 'json';
  if (/\.(md|markdown)$/.test(path)) return 'markdown';
  return fallback;
}

function resolveLanguage(file, overrideLang) {
  if (overrideLang && overrideLang !== 'auto') return overrideLang;
  if (file.lang && file.lang !== 'auto') return file.lang;
  return langFromName(file.name, detectLanguage(file.content));
}

function safeHttpUrl(value, base) {
  try {
    const url = new URL(value, base);
    if (!/^https?:$/.test(url.protocol)) return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

function filenameFromUrl(value) {
  try {
    const url = new URL(value);
    return decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) || url.hostname);
  } catch {
    return value;
  }
}

function shortOrigin(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}${parsed.pathname.substring(0, 42)}`;
  } catch {
    return url;
  }
}

function htmlBase(code, fallback) {
  const match = code.match(/<base\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  return (match && safeHttpUrl(match[1] || match[2] || match[3], fallback)) || fallback;
}

function referencesFor(file, explicitBase, defaultBaseUrl) {
  const text = file.content;
  const language = resolveLanguage(file, file.lang);
  const result = [];
  const base = file.url || htmlBase(text, explicitBase || defaultBaseUrl);
  const seen = new Set();

  function add(raw, from, to, kind) {
    if (!raw || from < 0 || to <= from || /^(?:data:|blob:|javascript:|#)/i.test(raw)) return;
    if (kind === 'js' && !/^(?:[./]|https?:\/\/|\/)/.test(raw)) return;
    const url = safeHttpUrl(raw.replace(/&amp;/gi, '&'), base);
    if (!url || seen.has(`${from}:${to}:${url}`)) return;
    seen.add(`${from}:${to}:${url}`);
    result.push({ raw, from, to, url, kind });
  }

  if (language === 'html') {
    const tagPattern = /<(script|link)\b[^>]*>/gi;
    let tag;
    while ((tag = tagPattern.exec(text)) && result.length < 300) {
      const tagText = tag[0];
      const isScript = tag[1].toLowerCase() === 'script';
      const attr = tagText.match(
        isScript
          ? /\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i
          : /\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i
      );
      if (!attr) continue;
      const value = attr[1] || attr[2] || attr[3] || '';
      const rel = tagText.match(/\brel\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
      const relationship = (rel?.[1] || rel?.[2] || rel?.[3] || '').toLowerCase();
      const asMatch = tagText.match(/\bas\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
      const asValue = (asMatch?.[1] || asMatch?.[2] || asMatch?.[3] || '').toLowerCase();
      const linkIsCode =
        relationship.includes('stylesheet') ||
        relationship.includes('modulepreload') ||
        (relationship.includes('preload') && ['script', 'style'].includes(asValue)) ||
        /\.(?:css|m?js|cjs|ts)(?:[?#]|$)/i.test(value);
      if (!isScript && !linkIsCode) continue;
      const offset = tagText.indexOf(value, attr.index);
      add(
        value,
        tag.index + offset,
        tag.index + offset + value.length,
        isScript ||
          relationship.includes('modulepreload') ||
          asValue === 'script' ||
          /\.(?:m?js|cjs|ts)(?:[?#]|$)/i.test(value)
          ? 'js'
          : 'css'
      );
    }
  }

  if (language === 'javascript' || language === 'typescript') {
    const patterns = [
      /\b(?:import|export)\s+(?:[\s\S]{0,160}?\s+from\s*)?["']([^"'\r\n]+)["']/g,
      /\b(?:import|require)\s*\(\s*["']([^"'\r\n]+)["']\s*\)/g,
      /\bnew\s+URL\s*\(\s*["']([^"'\r\n]+)["']\s*,\s*import\.meta\.url\s*\)/g,
    ];
    for (const regex of patterns) {
      let match;
      while ((match = regex.exec(text)) && result.length < 300) {
        const raw = match[1];
        const from = match.index + match[0].indexOf(raw);
        if (/\.(?:m?js|cjs|jsx|tsx?|css)(?:[?#]|$)/i.test(raw) || raw.startsWith('./') || raw.startsWith('../')) {
          add(raw, from, from + raw.length, /\.css(?:[?#]|$)/i.test(raw) ? 'css' : 'js');
        }
      }
    }
  }

  if (language === 'css') {
    const regex = /@import\s+(?:url\(\s*)?["']?([^"'\s);]+)["']?\s*\)?/gi;
    let match;
    while ((match = regex.exec(text)) && result.length < 300) {
      const raw = match[1];
      const from = match.index + match[0].indexOf(raw);
      add(raw, from, from + raw.length, 'css');
    }
  }

  return result.sort((a, b) => a.from - b.from || a.to - b.to);
}

function domCssPath(node) {
  if (!node || node.nodeType !== 1) return node?.nodeName || '';
  const parts = [];
  let current = node;
  while (current && current.nodeType === 1 && parts.length < 12) {
    let part = current.localName;
    if (current.id) {
      part += '#' + CSS.escape(current.id);
      parts.unshift(part);
      break;
    }
    const siblings = current.parentElement
      ? Array.from(current.parentElement.children).filter((n) => n.localName === current.localName)
      : [];
    if (siblings.length > 1) part += ':nth-of-type(' + (siblings.indexOf(current) + 1) + ')';
    parts.unshift(part);
    current = current.parentElement;
  }
  return parts.join(' > ');
}

function domPath(node, rootElement) {
  const indices = [];
  let n = node;
  while (n && n !== rootElement && indices.length < 128) {
    const p = n.parentNode;
    if (!p) return null;
    indices.unshift(Array.prototype.indexOf.call(p.childNodes, n));
    n = p;
  }
  return n === rootElement ? indices : null;
}

function domByPath(indices, rootElement) {
  let n = rootElement;
  for (const i of indices || []) {
    n = n?.childNodes?.[i];
    if (!n) return null;
  }
  return n;
}

// ============================================================================
// CODEMIRROR EXTENSIONS & THEME
// ============================================================================

const customHighlightStyle = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.keyword, tags.modifier], color: 'var(--accent)' },
    { tag: [tags.variableName, tags.name], color: 'var(--text)' },
    { tag: [tags.definition(tags.variableName), tags.function(tags.variableName)], color: 'var(--accent)' },
    { tag: [tags.string, tags.special(tags.string)], color: 'var(--green)' },
    { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--yellow)' },
    { tag: [tags.comment, tags.lineComment, tags.blockComment], color: 'var(--muted)', fontStyle: 'italic' },
    { tag: [tags.tagName, tags.typeName, tags.className], color: 'var(--red)' },
    { tag: [tags.attributeName, tags.propertyName], color: 'var(--yellow)' },
    { tag: [tags.operator, tags.punctuation], color: 'var(--text)' },
    { tag: tags.invalid, color: 'var(--red)', textDecoration: 'underline' },
  ]),
  { fallback: true }
);

function getLanguageExtension(lang) {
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

const refreshDecorationEffect = StateEffect.define();
const searchRefreshEffect = StateEffect.define();

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

function DomTreeItem({
  node,
  selectedNode,
  expandedSet,
  onToggle,
  onSelect,
}) {
  const children = useMemo(() => {
    if (!node.childNodes) return [];
    return Array.from(node.childNodes).filter(
      (n) => n.nodeType === 1 || n.nodeType === 8 || (n.nodeType === 3 && n.textContent.trim())
    );
  }, [node]);

  const hasChildren = children.length > 0;
  const isExpanded = expandedSet.has(node);
  const isSelected = selectedNode === node;

  const handleClick = () => {
    onSelect(node);
    if (hasChildren) {
      onToggle(node);
    }
  };

  return (
    <div role="treeitem" aria-expanded={hasChildren ? isExpanded : undefined}>
      <button
        type="button"
        className="dom-row"
        data-selected={String(isSelected)}
        onClick={handleClick}
      >
        <span className="dom-caret">{hasChildren ? (isExpanded ? '▾' : '▸') : ' '}</span>
        {node.nodeType === 1 ? (
          <>
            <span className="dom-punc">&lt;</span>
            <span className="dom-tag">{node.localName}</span>
            {Array.from(node.attributes)
              .slice(0, 16)
              .map((attr) => (
                <React.Fragment key="{attr.name}">
                  <span className="dom-attr"> {attr.name}</span>
                  <span className="dom-punc">=&quot;</span>
                  <span className="dom-string">{attr.value.slice(0, 180)}</span>
                  <span className="dom-punc">&quot;</span>
                </React.Fragment>
              ))}
            {node.attributes.length > 16 && <span className="dom-comment"> …</span>}
            <span className="dom-punc">&gt;</span>
          </>
        ) : node.nodeType === 3 ? (
          <span className="dom-string">{(node.textContent || '').trim().slice(0, 200)}</span>
        ) : (
          <span className="dom-comment">&lt;!-- {(node.textContent || '').slice(0, 160)} --&gt;</span>
        )}
      </button>

      {hasChildren && isExpanded && (
        <div className="dom-children" role="group">
          {children.slice(0, 600).map((child, idx) => (
            <DomTreeItem expandedSet="{expandedSet}" key="{idx}" node="{child}" onSelect="{onSelect}" onToggle="{onToggle}" selectedNode="{selectedNode}"/>
          ))}
          {children.length > 600 && <span className="dom-comment">… mais nós omitidos</span>}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// MAIN APPLICATION COMPONENT
// ============================================================================

export default function RodCodeWorkspace() {
  const defaultBaseUrl = useMemo(() => window.location.href.split('#')[0], []);

  // Project & File State
  const [filesMap, setFilesMap] = useState(() => new Map());
  const [openTabs, setOpenTabs] = useState([ROOT_ID]);
  const [activeId, setActiveId] = useState(ROOT_ID);
  const [explicitBase, setExplicitBase] = useState('');
  const [fileFilter, setFileFilter] = useState('');
  const [baseUrlInput, setBaseUrlInput] = useState(defaultBaseUrl);
  const [openUrlInput, setOpenUrlInput] = useState('');

  // Editor & UI State
  const [wordWrap, setWordWrap] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isFormatting, setIsFormatting] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [toastVisible, setToastVisible] = useState(false);
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const [editorMode, setEditorMode] = useState('cm6'); // 'cm6' | 'fallback'

  // Search State
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchResultsOpen, setSearchResultsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [searchRegex, setSearchRegex] = useState(false);
  const [searchMatches, setSearchMatches] = useState([]);
  const [searchIndex, setSearchIndex] = useState(-1);
  const [searchError, setSearchError] = useState('');

  // Inspector State
  const [inspectorTab, setInspectorTab] = useState('source'); // 'dom' | 'source' | 'network' | 'console' | 'diagnostics'
  const [networkEvents, setNetworkEvents] = useState([]);
  const [consoleEvents, setConsoleEvents] = useState([]);
  const [diagnosticsData, setDiagnosticsData] = useState(null);

  // DOM Inspector State
  const [domDoc, setDomDoc] = useState(null);
  const [domQuery, setDomQuery] = useState('');
  const [domSelectedNode, setDomSelectedNode] = useState(null);
  const [domExpandedNodes, setDomExpandedNodes] = useState(() => new Set());
  const [domNodeCount, setDomNodeCount] = useState('0 nós');

  // Mutable Refs for Async / CodeMirror Sync
  const filesRef = useRef(filesMap);
  filesRef.current = filesMap;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const explicitBaseRef = useRef(explicitBase);
  explicitBaseRef.current = explicitBase;
  const searchStateRef = useRef({ matches: [], index: -1 });
  searchStateRef.current = { matches: searchMatches, index: searchIndex };

  const editorContainerRef = useRef(null);
  const fallbackTextareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const searchInputRef = useRef(null);
  const searchResultsScrollRef = useRef(null);

  const cmViewRef = useRef(null);
  const compartmentsRef = useRef({ language: new Compartment(), wrap: new Compartment() });
  const projectVersionRef = useRef(0);
  const fetchQueueRef = useRef([]);
  const activeFetchesRef = useRef(0);
  const abortControllersRef = useRef(new Set());
  const scanTimersRef = useRef(new Map());
  const toastTimerRef = useRef(0);
  const inspectorSessionRef = useRef('');
  const lastReceivedHashRef = useRef('');

  const activeFile = filesMap.get(activeId) || {
    id: ROOT_ID,
    name: 'index.html',
    kind: 'root',
    url: '',
    source: 'local',
    lang: 'auto',
    content: '',
    refs: [],
    status: 'loaded',
    depth: 0,
    dirty: false,
    selection: 0,
    scrollTop: 0,
    error: '',
  };

  // Toast helper
  const showToast = useCallback((message) => {
    window.clearTimeout(toastTimerRef.current);
    setToastMsg(message);
    setToastVisible(true);
    toastTimerRef.current = window.setTimeout(() => {
      setToastVisible(false);
    }, 3500);
  }, []);

  // ==========================================================================
  // REMOTE ASSET QUEUE & SCANNER
  // ==========================================================================

  const cancelAllFetches = useCallback(() => {
    for (const controller of abortControllersRef.current) controller.abort();
    abortControllersRef.current.clear();
    fetchQueueRef.current = [];
    for (const timer of scanTimersRef.current.values()) window.clearTimeout(timer);
    scanTimersRef.current.clear();
  }, []);

  const runFetchQueue = useCallback(() => {
    const processNext = async (file, version) => {
      setFilesMap((prev) => {
        const next = new Map(prev);
        const current = next.get(file.id);
        if (current) next.set(file.id, { ...current, status: 'loading', error: '' });
        return next;
      });

      const controller = new AbortController();
      abortControllersRef.current.add(controller);
      const timeout = window.setTimeout(() => controller.abort(), LIMITS.timeout);

      try {
        const response = await fetch(file.url, {
          method: 'GET',
          mode: 'cors',
          credentials: 'omit',
          cache: 'default',
          redirect: 'follow',
          signal: controller.signal,
          headers: { Accept: 'text/plain, text/javascript, text/css, text/html, */*;q=0.6' },
        });
        if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
        const length = Number(response.headers.get('content-length') || '0');
        if (length > LIMITS.bytes) throw new Error(`Arquivo maior que ${Math.round(LIMITS.bytes / 1000000)} MB`);
        const code = await response.text();
        if (code.length > LIMITS.bytes) throw new Error('Arquivo muito grande para abrir');
        if (version !== projectVersionRef.current) return;

        setFilesMap((prev) => {
          const next = new Map(prev);
          const current = next.get(file.id);
          if (!current || current.generation !== version) return prev;
          const updated = {
            ...current,
            content: current.dirty ? current.content : code,
            status: 'loaded',
          };
          updated.refs = referencesFor(updated, explicitBaseRef.current, defaultBaseUrl);
          next.set(file.id, updated);

          // Enqueue newly discovered references
          for (const ref of updated.refs) {
            if (updated.depth >= LIMITS.depth || next.size >= LIMITS.files) break;
            if (next.has(ref.url)) continue;
            const remote = {
              id: ref.url,
              url: ref.url,
              name: filenameFromUrl(ref.url),
              source: 'remote',
              kind: ref.kind,
              lang: langFromName(ref.url, ref.kind === 'css' ? 'css' : 'javascript'),
              content: '',
              refs: [],
              status: 'queued',
              depth: updated.depth + 1,
              dirty: false,
              selection: 0,
              scrollTop: 0,
              error: '',
              generation: version,
            };
            next.set(remote.id, remote);
            fetchQueueRef.current.push({ id: remote.id, version });
          }

          if (file.id === activeIdRef.current && !current.dirty && cmViewRef.current) {
            cmViewRef.current.dispatch({
              changes: { from: 0, to: cmViewRef.current.state.doc.length, insert: code },
            });
          }
          return next;
        });
      } catch (error) {
        if (version !== projectVersionRef.current) return;
        const errorMsg =
          error?.name === 'AbortError'
            ? 'Tempo limite de leitura excedido'
            : error instanceof TypeError
            ? 'Rede ou CORS: servidor não permite leitura cross-origin'
            : String(error?.message || error);

        setFilesMap((prev) => {
          const next = new Map(prev);
          const current = next.get(file.id);
          if (current) next.set(file.id, { ...current, status: 'error', error: errorMsg });
          return next;
        });

        if (file.id === activeIdRef.current) {
          showToast(`${file.name}: ${errorMsg}`);
        }
      } finally {
        window.clearTimeout(timeout);
        abortControllersRef.current.delete(controller);
        activeFetchesRef.current--;
        runFetchQueue();
      }
    };

    while (activeFetchesRef.current < LIMITS.concurrent && fetchQueueRef.current.length > 0) {
      const task = fetchQueueRef.current.shift();
      const file = filesRef.current.get(task.id);
      if (!file || file.status !== 'queued' || task.version !== projectVersionRef.current) continue;
      activeFetchesRef.current++;
      void processNext(file, task.version);
    }
  }, [defaultBaseUrl, showToast]);

  const scanFileAndEnqueue = useCallback(
    (fileId, contentOverride = null) => {
      setFilesMap((prev) => {
        const next = new Map(prev);
        const file = next.get(fileId);
        if (!file || file.generation !== projectVersionRef.current) return prev;
        const target = contentOverride !== null ? { ...file, content: contentOverride } : { ...file };
        target.refs = referencesFor(target, explicitBaseRef.current, defaultBaseUrl);
        next.set(fileId, target);

        for (const ref of target.refs) {
          if (target.depth >= LIMITS.depth || next.size >= LIMITS.files) break;
          if (next.has(ref.url)) continue;
          const remote = {
            id: ref.url,
            url: ref.url,
            name: filenameFromUrl(ref.url),
            source: 'remote',
            kind: ref.kind,
            lang: langFromName(ref.url, ref.kind === 'css' ? 'css' : 'javascript'),
            content: '',
            refs: [],
            status: 'queued',
            depth: target.depth + 1,
            dirty: false,
            selection: 0,
            scrollTop: 0,
            error: '',
            generation: projectVersionRef.current,
          };
          next.set(remote.id, remote);
          fetchQueueRef.current.push({ id: remote.id, version: projectVersionRef.current });
        }
        return next;
      });

      if (fileId === activeIdRef.current && cmViewRef.current) {
        cmViewRef.current.dispatch({ effects: refreshDecorationEffect.of(null) });
      }
      window.setTimeout(runFetchQueue, 0);
    },
    [defaultBaseUrl, runFetchQueue]
  );

  const scheduleScan = useCallback(
    (fileId, content, immediate = false) => {
      window.clearTimeout(scanTimersRef.current.get(fileId));
      scanTimersRef.current.set(
        fileId,
        window.setTimeout(() => {
          scanTimersRef.current.delete(fileId);
          scanFileAndEnqueue(fileId, content);
        }, immediate ? 0 : 240)
      );
    },
    [scanFileAndEnqueue]
  );

  // ==========================================================================
  // PROJECT & TAB MANAGEMENT
  // ==========================================================================

  const saveActiveEditorState = useCallback(() => {
    const id = activeIdRef.current;
    const view = cmViewRef.current;
    const fb = fallbackTextareaRef.current;
    setFilesMap((prev) => {
      const current = prev.get(id);
      if (!current) return prev;
      const next = new Map(prev);
      next.set(id, {
        ...current,
        content: view ? view.state.doc.toString() : fb ? fb.value : current.content,
        selection: view ? view.state.selection.main.head : fb ? fb.selectionStart || 0 : current.selection,
        scrollTop: view ? view.scrollDOM.scrollTop : fb ? fb.scrollTop : current.scrollTop,
      });
      return next;
    });
  }, []);

  const switchFile = useCallback(
    (id) => {
      if (!filesRef.current.has(id)) return;
      if (id !== activeIdRef.current) {
        saveActiveEditorState();
      }
      setActiveId(id);
      setOpenTabs((prev) => (prev.includes(id) ? prev : [...prev, id]));

      const target = filesRef.current.get(id);
      if (target && cmViewRef.current) {
        const view = cmViewRef.current;
        const lang = resolveLanguage(target, target.lang);
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: target.content },
          selection: { anchor: Math.min(target.selection || 0, target.content.length) },
          effects: [
            compartmentsRef.current.language.reconfigure(getLanguageExtension(lang)),
            refreshDecorationEffect.of(null),
          ],
        });
        window.requestAnimationFrame(() => {
          if (cmViewRef.current) cmViewRef.current.scrollDOM.scrollTop = target.scrollTop || 0;
        });
      } else if (target && fallbackTextareaRef.current) {
        const fb = fallbackTextareaRef.current;
        fb.value = target.content;
        fb.selectionStart = fb.selectionEnd = Math.min(target.selection || 0, target.content.length);
        fb.scrollTop = target.scrollTop || 0;
      }
    },
    [saveActiveEditorState]
  );

  const closeTab = useCallback(
    (id, e) => {
      e?.stopPropagation();
      setOpenTabs((prev) => {
        const index = prev.indexOf(id);
        if (index < 0) return prev;
        const next = prev.filter((item) => item !== id);
        if (activeIdRef.current === id) {
          const fallbackTab = next[Math.max(0, index - 1)] || ROOT_ID;
          window.setTimeout(() => switchFile(fallbackTab), 0);
        }
        return next;
      });
    },
    [switchFile]
  );

  const openReference = useCallback(
    (ref) => {
      if (!filesRef.current.has(ref.url)) {
        const owner = filesRef.current.get(activeIdRef.current);
        if (!owner || filesRef.current.size >= LIMITS.files) {
          showToast('Limite de arquivos atingido.');
          return;
        }
        const remote = {
          id: ref.url,
          url: ref.url,
          name: filenameFromUrl(ref.url),
          source: 'remote',
          kind: ref.kind,
          lang: langFromName(ref.url, ref.kind === 'css' ? 'css' : 'javascript'),
          content: '',
          refs: [],
          status: 'queued',
          depth: owner.depth + 1,
          dirty: false,
          selection: 0,
          scrollTop: 0,
          error: '',
          generation: projectVersionRef.current,
        };
        setFilesMap((prev) => {
          const next = new Map(prev);
          next.set(remote.id, remote);
          return next;
        });
        fetchQueueRef.current.push({ id: remote.id, version: projectVersionRef.current });
        window.setTimeout(runFetchQueue, 0);
      }
      window.setTimeout(() => switchFile(ref.url), 0);
    },
    [runFetchQueue, showToast, switchFile]
  );

  const loadDomTree = useCallback((htmlCode) => {
    const parsed = new DOMParser().parseFromString(htmlCode, 'text/html');
    setDomDoc(parsed);
    const rootEl = parsed.documentElement;
    if (rootEl) {
      setDomExpandedNodes(new Set([rootEl]));
      setDomSelectedNode(rootEl);
    } else {
      setDomExpandedNodes(new Set());
      setDomSelectedNode(null);
    }
    setDomNodeCount(`${parsed.querySelectorAll('*').length.toLocaleString('pt-BR')} nós`);
  }, []);

  const resetProject = useCallback(
    (code, options = {}) => {
      projectVersionRef.current += 1;
      cancelAllFetches();
      const newExplicitBase = options.base || '';
      setExplicitBase(newExplicitBase);
      if (newExplicitBase) setBaseUrlInput(newExplicitBase);

      const detected = detectLanguage(code);
      const name = options.name || (detected === 'html' ? 'index.html' : `codigo.${EXT_FOR[detected] || 'txt'}`);
      const lang =
        options.lang && options.lang !== 'auto'
          ? options.lang
          : options.name
          ? langFromName(name, detected)
          : detected;

      const rootFile = {
        id: ROOT_ID,
        name,
        kind: 'root',
        url: '',
        source: 'local',
        lang,
        content: code,
        refs: [],
        status: 'loaded',
        depth: 0,
        dirty: false,
        selection: 0,
        scrollTop: 0,
        error: '',
        generation: projectVersionRef.current,
      };
      rootFile.refs = referencesFor(rootFile, newExplicitBase, defaultBaseUrl);

      const initialMap = new Map([[ROOT_ID, rootFile]]);
      for (const ref of rootFile.refs) {
        if (initialMap.size >= LIMITS.files) break;
        if (initialMap.has(ref.url)) continue;
        const remote = {
          id: ref.url,
          url: ref.url,
          name: filenameFromUrl(ref.url),
          source: 'remote',
          kind: ref.kind,
          lang: langFromName(ref.url, ref.kind === 'css' ? 'css' : 'javascript'),
          content: '',
          refs: [],
          status: 'queued',
          depth: 1,
          dirty: false,
          selection: 0,
          scrollTop: 0,
          error: '',
          generation: projectVersionRef.current,
        };
        initialMap.set(remote.id, remote);
        fetchQueueRef.current.push({ id: remote.id, version: projectVersionRef.current });
      }

      setFilesMap(initialMap);
      setOpenTabs([ROOT_ID]);
      setActiveId(ROOT_ID);

      if (cmViewRef.current) {
        const view = cmViewRef.current;
        const resolvedLang = resolveLanguage(rootFile, rootFile.lang);
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: code },
          selection: { anchor: 0 },
          effects: [
            compartmentsRef.current.language.reconfigure(getLanguageExtension(resolvedLang)),
            refreshDecorationEffect.of(null),
          ],
        });
        view.scrollDOM.scrollTop = 0;
      } else if (fallbackTextareaRef.current) {
        fallbackTextareaRef.current.value = code;
      }

      loadDomTree(code);
      window.setTimeout(runFetchQueue, 0);
    },
    [cancelAllFetches, defaultBaseUrl, loadDomTree, runFetchQueue]
  );

  // ==========================================================================
  // CODEMIRROR INITIALIZATION
  // ==========================================================================

  useEffect(() => {
    if (!editorContainerRef.current) return;

    const resourcePlugin = ViewPlugin.fromClass(
      class {
        constructor(editor) {
          this.decorations = this.build(editor);
        }
        update(update) {
          if (
            update.docChanged ||
            update.viewportChanged ||
            update.transactions.some((tx) => tx.effects.some((effect) => effect.is(refreshDecorationEffect)))
          ) {
            this.decorations = this.build(update.view);
          }
        }
        build(editor) {
          const file = filesRef.current.get(activeIdRef.current);
          if (!file) return Decoration.none;
          const shadow = { ...file, content: editor.state.doc.toString() };
          const refs = referencesFor(shadow, explicitBaseRef.current, defaultBaseUrl);
          const marks = [];
          for (const ref of refs) {
            if (!editor.visibleRanges.some(({ from, to }) => ref.from < to && ref.to > from)) continue;
            marks.push(
              Decoration.mark({
                class: 'cm-resource-link',
                attributes: { 'data-resource-url': ref.url, title: `Abrir ${ref.raw} no explorador` },
              }).range(ref.from, ref.to)
            );
          }
          return marks.length ? Decoration.set(marks, true) : Decoration.none;
        }
      },
      { decorations: (plugin) => plugin.decorations }
    );

    const searchPlugin = ViewPlugin.fromClass(
      class {
        constructor(editor) {
          this.decorations = this.build(editor);
        }
        update(update) {
          if (
            update.docChanged ||
            update.viewportChanged ||
            update.transactions.some((tx) => tx.effects.some((effect) => effect.is(searchRefreshEffect)))
          ) {
            this.decorations = this.build(update.view);
          }
        }
        build(editor) {
          const { matches, index } = searchStateRef.current;
          if (!matches.length) return Decoration.none;
          const marks = [];
          for (const range of editor.visibleRanges) {
            for (let i = 0; i < matches.length; i++) {
              const match = matches[i];
              if (match.to < range.from) continue;
              if (match.from > range.to) break;
              if (match.from >= match.to) continue;
              marks.push(
                Decoration.mark({
                  class: i === index ? 'cm-search-current' : 'cm-search-match',
                }).range(match.from, match.to)
              );
            }
          }
          return marks.length ? Decoration.set(marks, true) : Decoration.none;
        }
      },
      { decorations: (plugin) => plugin.decorations }
    );

    try {
      const startState = EditorState.create({
        doc: filesRef.current.get(ROOT_ID)?.content || '',
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          drawSelection(),
          highlightActiveLine(),
          history(),
          foldGutter({
            markerDOM(open) {
              const mark = document.createElement('span');
              mark.textContent = open ? '⌄' : '›';
              mark.setAttribute('aria-label', open ? 'Recolher' : 'Expandir');
              return mark;
            },
          }),
          bracketMatching(),
          indentOnInput(),
          customHighlightStyle,
          closeBrackets(),
          autocompletion(),
          highlightSelectionMatches(),
          compartmentsRef.current.language.of(html()),
          compartmentsRef.current.wrap.of(EditorView.lineWrapping),
          resourcePlugin,
          searchPlugin,
          EditorView.domEventHandlers({
            click(event) {
              const el = event.target instanceof Element ? event.target.closest('.cm-resource-link') : null;
              const url = el?.getAttribute('data-resource-url');
              if (!url) return false;
              const owner = filesRef.current.get(activeIdRef.current);
              const currentDoc = cmViewRef.current?.state.doc.toString() || '';
              const ref =
                owner?.refs.find((entry) => entry.url === url) ||
                referencesFor({ ...owner, content: currentDoc }, explicitBaseRef.current, defaultBaseUrl).find(
                  (entry) => entry.url === url
                );
              if (!ref) return false;
              event.preventDefault();
              openReference(ref);
              setSidebarOpen(false);
              return true;
            },
          }),
          keymap.of([
            ...defaultKeymap,
            ...historyKeymap,
            ...foldKeymap,
            ...searchKeymap,
            ...completionKeymap,
            ...closeBracketsKeymap,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const newContent = update.state.doc.toString();
              const id = activeIdRef.current;
              setFilesMap((prev) => {
                const file = prev.get(id);
                if (!file) return prev;
                const next = new Map(prev);
                next.set(id, { ...file, content: newContent, dirty: true });
                return next;
              });
              scheduleScan(id, newContent, false);
            }
            if (update.docChanged || update.selectionSet) {
              const head = update.state.selection.main.head;
              const line = update.state.doc.lineAt(head);
              setCursorPos({ line: line.number, col: head - line.from + 1 });
            }
          }),
          EditorView.theme(
            {
              '&': { backgroundColor: 'var(--bg)', color: 'var(--text)' },
              '.cm-content': { minHeight: '100%' },
              '.cm-cursor': { borderLeftColor: 'var(--accent)' },
              '.cm-focused': { outline: 'none' },
            },
            { dark: true }
          ),
        ],
      });

      const view = new EditorView({
        state: startState,
        parent: editorContainerRef.current,
      });
      cmViewRef.current = view;
      setEditorMode('cm6');

      return () => {
        view.destroy();
        cmViewRef.current = null;
      };
    } catch (error) {
      console.error('CodeMirror error:', error);
      setEditorMode('fallback');
      showToast('CodeMirror não carregou. Modo texto ativo.');
    }
  }, [defaultBaseUrl, openReference, scheduleScan, showToast]);

  // ==========================================================================
  // INITIAL BOOTSTRAP & URL HASH / POSTMESSAGE LISTENERS
  // ==========================================================================

  const openHtmlUrl = useCallback(
    async (inputUrl) => {
      const url = safeHttpUrl(inputUrl, defaultBaseUrl);
      if (!url) {
        showToast('Informe uma URL HTTP(S) válida.');
        return;
      }
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), LIMITS.timeout);
      try {
        const response = await fetch(url, { credentials: 'omit', mode: 'cors', signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const text = await response.text();
        resetProject(text, { name: filenameFromUrl(url) || 'index.html', lang: 'html', base: url });
        setSidebarOpen(false);
      } catch (error) {
        showToast(`Erro ao abrir URL (CORS): ${error?.message || error}`);
      } finally {
        window.clearTimeout(timeout);
      }
    },
    [defaultBaseUrl, resetProject, showToast]
  );

  useEffect(() => {
    let hashPayload = null;
    try {
      hashPayload = parseHash();
    } catch {}

    const defaultHtml =
      '<!DOCTYPE html>\n<html lang="pt-BR">\n  <head>\n    <title>Meu projeto</title>\n  </head>\n  <body>\n    <h1>Olá!</h1>\n  </body>\n</html>\n';

    if (hashPayload?.code !== null && hashPayload?.code !== undefined) {
      resetProject(hashPayload.code, hashPayload);
      lastReceivedHashRef.current = window.location.hash;
    } else if (hashPayload?.url) {
      resetProject(defaultHtml, { lang: 'html', name: 'index.html' });
      lastReceivedHashRef.current = window.location.hash;
      void openHtmlUrl(hashPayload.url);
    } else {
      resetProject(defaultHtml, { lang: 'html', name: 'index.html' });
    }

    const handleHashChange = () => {
      if (!window.location.hash || window.location.hash === lastReceivedHashRef.current) return;
      try {
        const payload = parseHash();
        if (!payload) return;
        lastReceivedHashRef.current = window.location.hash;
        if (payload.code !== null) {
          resetProject(payload.code, payload);
          showToast('Código recebido.');
        } else if (payload.url) {
          void openHtmlUrl(payload.url);
        }
      } catch (error) {
        showToast(`Base64 inválido: ${error.message}`);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [openHtmlUrl, resetProject, showToast]);

  // Rod Inspector Window PostMessage Bridge
  useEffect(() => {
    const handleMessage = (event) => {
      if (event.source !== window.opener || event.data?.rodInspector !== 1) return;
      try {
        if (!/^https?:$/.test(new URL(event.origin).protocol)) return;
      } catch {
        return;
      }
      const payload = event.data.payload;
      if (!payload) return;

      if (payload.kind === 'selection' && payload.session === inspectorSessionRef.current) {
        setInspectorTab('dom');
        if (domDoc?.documentElement) {
          let target = null;
          try {
            if (payload.selector) target = domDoc.querySelector(payload.selector);
          } catch {}
          const resolved = target || domByPath(payload.path, domDoc.documentElement);
          if (resolved) {
            const chain = new Set();
            let curr = resolved;
            while (curr && curr !== domDoc.documentElement) {
              chain.add(curr);
              curr = curr.parentNode;
            }
            chain.add(domDoc.documentElement);
            setDomExpandedNodes(chain);
            setDomSelectedNode(resolved);
          }
        }
        return;
      }

      if (payload.kind === 'snapshot') {
        if (inspectorSessionRef.current && payload.session !== inspectorSessionRef.current) return;
        inspectorSessionRef.current = payload.session || '';
        resetProject(payload.html || '', { lang: 'html', name: 'index.html', base: payload.url || '' });
        setDiagnosticsData({
          url: payload.url,
          title: payload.title,
          time: payload.time,
          userAgent: payload.userAgent,
          htmlLength: (payload.html || '').length,
        });
        setNetworkEvents((payload.network || []).slice(-600));
        setConsoleEvents((payload.console || []).slice(-600));
      } else if (payload.kind === 'event' && payload.session === inspectorSessionRef.current) {
        if (payload.channel === 'network') {
          setNetworkEvents((prev) => [...prev.slice(-599), payload.data]);
        } else if (payload.channel === 'console') {
          setConsoleEvents((prev) => [...prev.slice(-599), payload.data]);
        }
      }
    };

    window.addEventListener('message', handleMessage);
    if (window.opener) {
      window.opener.postMessage({ rodInspector: 1, kind: 'ready' }, '*');
    }
    return () => window.removeEventListener('message', handleMessage);
  }, [domDoc, resetProject]);

  // ==========================================================================
  // SEARCH & VIRTUALIZATION LOGIC
  // ==========================================================================

  const goToSearchResult = useCallback(
    (targetIdx, matchesList = searchMatches) => {
      if (!matchesList.length) return;
      const wrappedIdx = (targetIdx + matchesList.length) % matchesList.length;
      setSearchIndex(wrappedIdx);
      searchStateRef.current = { matches: matchesList, index: wrappedIdx };

      const { from, to } = matchesList[wrappedIdx];
      if (cmViewRef.current) {
        cmViewRef.current.dispatch({
          selection: { anchor: from, head: to },
          effects: [
            EditorView.scrollIntoView(from, { y: 'center', x: 'center', yMargin: 65, xMargin: 30 }),
            searchRefreshEffect.of(null),
          ],
        });
      } else if (fallbackTextareaRef.current) {
        const fb = fallbackTextareaRef.current;
        fb.setSelectionRange(from, to);
        const before = fb.value.slice(0, from);
        const line = before.split('\n').length - 1;
        fb.scrollTop = Math.max(0, line * parseFloat(getComputedStyle(fb).lineHeight) - fb.clientHeight / 2);
      }
    },
    [searchMatches]
  );

  useEffect(() => {
    if (!searchOpen) {
      setSearchMatches([]);
      setSearchIndex(-1);
      setSearchError('');
      searchStateRef.current = { matches: [], index: -1 };
      cmViewRef.current?.dispatch({ effects: searchRefreshEffect.of(null) });
      return;
    }

    const timer = window.setTimeout(() => {
      if (!searchQuery) {
        setSearchMatches([]);
        setSearchIndex(-1);
        setSearchError('');
        searchStateRef.current = { matches: [], index: -1 };
        cmViewRef.current?.dispatch({ effects: searchRefreshEffect.of(null) });
        return;
      }

      const code = cmViewRef.current ? cmViewRef.current.state.doc.toString() : activeFile.content;
      const found = [];
      try {
        const flags = searchCaseSensitive ? 'g' : 'gi';
        const pattern = searchRegex ? searchQuery : searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(pattern, flags);
        let match;
        while ((match = regex.exec(code)) && found.length < 20000) {
          if (match[0].length === 0) {
            regex.lastIndex++;
            continue;
          }
          found.push({ from: match.index, to: match.index + match[0].length });
        }
        setSearchError('');
        setSearchMatches(found);

        const head = cmViewRef.current ? cmViewRef.current.state.selection.main.head : 0;
        const nextIdx = found.findIndex((m) => m.from >= head);
        const chosenIdx = nextIdx >= 0 ? nextIdx : found.length ? 0 : -1;
        setSearchIndex(chosenIdx);
        searchStateRef.current = { matches: found, index: chosenIdx };

        cmViewRef.current?.dispatch({ effects: searchRefreshEffect.of(null) });
        if (chosenIdx >= 0) {
          goToSearchResult(chosenIdx, found);
        }
      } catch {
        setSearchError('Regex inválida');
        setSearchMatches([]);
        setSearchIndex(-1);
        searchStateRef.current = { matches: [], index: -1 };
        cmViewRef.current?.dispatch({ effects: searchRefreshEffect.of(null) });
      }
    }, 90);

    return () => window.clearTimeout(timer);
  }, [searchQuery, searchCaseSensitive, searchRegex, searchOpen, activeFile.content, goToSearchResult]);

  // TanStack Virtualizer instance for search results list
  const [, forceVirtualRender] = useState(0);
  const virtualizer = useMemo(() => {
    return new Virtualizer({
      count: searchMatches.length,
      getScrollElement: () => searchResultsScrollRef.current,
      estimateSize: () => 32,
      overscan: 6,
      observeElementRect,
      observeElementOffset,
      scrollToFn: elementScroll,
      onChange: () => forceVirtualRender((n) => n + 1),
    });
  }, []);

  virtualizer.setOptions({
    ...virtualizer.options,
    count: searchMatches.length,
  });

  useEffect(() => {
    if (searchResultsOpen) {
      return virtualizer._didMount();
    }
  }, [searchResultsOpen, virtualizer]);

  // ==========================================================================
  // TOOLBAR & FILE ACTIONS
  // ==========================================================================

  const handleLanguageChange = (e) => {
    const newLang = e.target.value;
    setFilesMap((prev) => {
      const next = new Map(prev);
      const current = next.get(activeId);
      if (current) next.set(activeId, { ...current, lang: newLang });
      return next;
    });

    if (cmViewRef.current) {
      const resolved = resolveLanguage(activeFile, newLang);
      cmViewRef.current.dispatch({
        effects: compartmentsRef.current.language.reconfigure(getLanguageExtension(resolved)),
      });
    }
    scheduleScan(activeId, activeFile.content, true);
  };

  const handleToggleWrap = () => {
    const nextWrap = !wordWrap;
    setWordWrap(nextWrap);
    if (cmViewRef.current) {
      cmViewRef.current.dispatch({
        effects: compartmentsRef.current.wrap.reconfigure(nextWrap ? EditorView.lineWrapping : []),
      });
    }
  };

  const handleFormatCode = async () => {
    const lang = resolveLanguage(activeFile, activeFile.lang);
    const cfg = {
      javascript: { parser: 'babel', plugins: ['babel', 'estree', 'html', 'postcss'] },
      typescript: { parser: 'typescript', plugins: ['typescript', 'estree', 'html', 'postcss'] },
      html: { parser: 'html', plugins: ['html', 'babel', 'estree', 'typescript', 'postcss'] },
      css: { parser: 'css', plugins: ['postcss'] },
      json: { parser: 'json', plugins: ['babel', 'estree'] },
      markdown: { parser: 'markdown', plugins: ['markdown'] },
    }[lang];

    if (!cfg) {
      showToast('Selecione uma linguagem compatível com Prettier.');
      return;
    }

    setIsFormatting(true);
    try {
      await loadScript(`${PRETTIER_BASE}/standalone.js`);
      await Promise.all(cfg.plugins.map((name) => loadScript(`${PRETTIER_BASE}/plugins/${name}.js`)));
      if (!window.prettier?.format || !window.prettierPlugins) throw new Error('Prettier indisponível');

      const code = cmViewRef.current ? cmViewRef.current.state.doc.toString() : activeFile.content;
      const formatted = await window.prettier.format(code, {
        parser: cfg.parser,
        plugins: window.prettierPlugins,
        tabWidth: 2,
        singleQuote: true,
        semi: true,
        printWidth: 100,
        endOfLine: 'lf',
      });

      if (formatted !== code) {
        if (cmViewRef.current) {
          cmViewRef.current.dispatch({
            changes: { from: 0, to: cmViewRef.current.state.doc.length, insert: formatted },
          });
        }
        setFilesMap((prev) => {
          const next = new Map(prev);
          const current = next.get(activeId);
          if (current) next.set(activeId, { ...current, content: formatted, dirty: true });
          return next;
        });
        scheduleScan(activeId, formatted, true);
        showToast('Arquivo formatado com Prettier ✨');
      } else {
        showToast('O arquivo já está formatado.');
      }
    } catch (error) {
      showToast(`Prettier: ${error?.message || error}`);
    } finally {
      setIsFormatting(false);
    }
  };

  const copyToClipboard = async (text) => {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const temp = document.createElement('textarea');
    temp.value = text;
    temp.style.position = 'fixed';
    temp.style.left = '-200vw';
    document.body.appendChild(temp);
    temp.select();
    const ok = document.execCommand('copy');
    temp.remove();
    if (!ok) throw new Error('Cópia bloqueada');
  };

  const handleCopyCode = async () => {
    try {
      const code = cmViewRef.current ? cmViewRef.current.state.doc.toString() : activeFile.content;
      await copyToClipboard(code);
      showToast('Código copiado.');
    } catch (e) {
      showToast(e.message);
    }
  };

  const handleCopyLink = async () => {
    try {
      const code = cmViewRef.current ? cmViewRef.current.state.doc.toString() : activeFile.content;
      const hash = new URLSearchParams({
        code: encodeBase64UrlUtf8(code),
        lang: resolveLanguage(activeFile, activeFile.lang),
        name: activeFile.name,
        base: activeFile.url || explicitBase || defaultBaseUrl,
      });
      const url = `${window.location.href.split('#')[0]}#${hash}`;
      await copyToClipboard(url);
      showToast('Link Base64 copiado.');
    } catch (error) {
      showToast(error.message);
    }
  };

  const handleSaveFile = useCallback(() => {
    const file = filesRef.current.get(activeIdRef.current);
    if (!file) return;
    const code = cmViewRef.current ? cmViewRef.current.state.doc.toString() : file.content;
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const extension = EXT_FOR[resolveLanguage(file, file.lang)] || 'txt';
    const name = file.name || `codigo.${extension}`;
    link.download = /\.[a-z0-9]+$/i.test(name) ? name : `${name}.${extension}`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 3500);
  }, []);

  const handleOpenLocalFile = async (e) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    try {
      const code = await selected.text();
      resetProject(code, { name: selected.name, lang: langFromName(selected.name) });
      showToast(`Aberto: ${selected.name}`);
    } catch (error) {
      showToast(`Falha: ${error.message}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleSetBaseUrl = () => {
    const url = safeHttpUrl(baseUrlInput.trim(), defaultBaseUrl);
    if (!url) {
      showToast('URL base inválida.');
      return;
    }
    const root = filesRef.current.get(ROOT_ID);
    resetProject(root?.content || '', {
      name: root?.name || 'index.html',
      lang: root?.lang || 'auto',
      base: url,
    });
    showToast('URL base atualizada.');
  };

  const handleReloadAssets = () => {
    let count = 0;
    setFilesMap((prev) => {
      const next = new Map(prev);
      for (const [id, file] of next.entries()) {
        if (id === ROOT_ID || file.dirty) continue;
        next.set(id, { ...file, status: 'queued', error: '' });
        fetchQueueRef.current.push({ id, version: projectVersionRef.current });
        count++;
      }
      return next;
    });
    if (!count) {
      showToast('Não há arquivos remotos para recarregar.');
      return;
    }
    window.setTimeout(runFetchQueue, 0);
    showToast(`Recarregando ${count} arquivos…`);
  };

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        handleSaveFile();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => {
          searchInputRef.current?.focus({ preventScroll: true });
          searchInputRef.current?.select();
        }, 10);
      }
      if (event.key === 'Escape') {
        setSidebarOpen(false);
        if (searchOpen) {
          setSearchOpen(false);
          setSearchResultsOpen(false);
          cmViewRef.current?.focus();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleSaveFile, searchOpen]);

  // ==========================================================================
  // COMPUTED DATA FOR RENDERING
  // ==========================================================================

  const groupedTree = useMemo(() => {
    const filter = fileFilter.trim().toLowerCase();
    const groups = [
      { kind: 'html', name: 'HTML / PRINCIPAL', files: [] },
      { kind: 'js', name: 'JAVASCRIPT', files: [] },
      { kind: 'css', name: 'CSS', files: [] },
    ];
    for (const file of filesMap.values()) {
      if (!`${file.name} ${file.url}`.toLowerCase().includes(filter)) continue;
      if (file.id === ROOT_ID) groups[0].files.push(file);
      else groups[file.kind === 'css' ? 2 : 1].files.push(file);
    }
    return groups.filter((g) => g.files.length > 0);
  }, [filesMap, fileFilter]);

  const domSearchMatches = useMemo(() => {
    const q = domQuery.trim();
    if (!q || !domDoc) return null;
    try {
      return Array.from(domDoc.querySelectorAll(q)).slice(0, 300);
    } catch {
      const needle = q.toLowerCase();
      return Array.from(domDoc.querySelectorAll('*'))
        .filter((n) => n.localName.includes(needle) || n.id.toLowerCase().includes(needle))
        .slice(0, 300);
    }
  }, [domQuery, domDoc]);

  const lineCount = useMemo(() => activeFile.content.split('\n').length, [activeFile.content]);

  // ==========================================================================
  // RENDER
  // ==========================================================================

  return (
    <div className={`rod-workspace ${sidebarOpen ? 'sidebar-open' : ''}`}>
      <style>{`
        :root {
          --bg: #0a0a0b;
          --panel: #111113;
          --panel-2: #18181b;
          --panel-3: #222226;
          --border: #27272a;
          --text: #fafafa;
          --muted: #a1a1aa;
          --accent: #3b82f6;
          --green: #22c55e;
          --yellow: #eab308;
          --red: #ef4444;
          --accent-subtle: rgba(59, 130, 246, 0.15);
          --accent-hover: #2563eb;
          --panel-hover: #27272a;
          --panel-active: #3f3f46;
          --font: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        }
        * { box-sizing: border-box; }
        html, body, #root { width: 100%; height: 100%; margin: 0; overflow: hidden; background: var(--bg); color: var(--text); font-family: var(--font); }
        .rod-workspace { display: flex; flex-direction: column; width: 100%; height: 100vh; height: 100dvh; color-scheme: dark; }
        .rod-workspace button, .rod-workspace input, .rod-workspace select { font: inherit; }
        .rod-workspace button { font-size: 12px; -webkit-tap-highlight-color: transparent; touch-action: manipulation; cursor: pointer; }
        .rod-workspace button:focus-visible, .rod-workspace input:focus-visible, .rod-workspace select:focus-visible, .rod-workspace textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
        .rod-workspace button:disabled { opacity: .55; cursor: progress; }
        .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }

        .topbar { flex: none; z-index: 7; background: var(--panel); border-bottom: 1px solid var(--border); padding-top: env(safe-area-inset-top, 0px); }
        .titlebar { min-height: 37px; padding: 3px 9px; display: flex; align-items: center; gap: 7px; }
        .brand { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
        .brand-mark { display: grid; place-items: center; width: 25px; height: 25px; border-radius: 6px; background: var(--panel-3); color: var(--accent); font: bold 13px var(--mono); border: 1px solid var(--border); }
        .brand-name { font-weight: 700; font-size: 13px; letter-spacing: -.3px; white-space: nowrap; color: var(--text); }
        #crumb { overflow: hidden; color: var(--muted); text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
        .icon-button, .toolbar button, .sidebar button, .tabs button, .refs button {
          border: 1px solid var(--border); border-radius: 6px; background: var(--panel-2); color: var(--text);
          min-height: 27px; padding: 3px 8px; transition: background .15s ease, border-color .15s ease;
        }
        .icon-button:hover, .toolbar button:hover, .sidebar button:hover, .tabs button:hover, .refs button:hover { background: var(--panel-3); border-color: var(--muted); }
        .icon-button { flex: none; display: grid; place-items: center; font-size: 14px; width: 29px; padding: 0; }
        .icon-button[aria-pressed="true"] { color: var(--accent); border-color: var(--accent); background: var(--accent-subtle); }
        .language { max-width: 118px; min-width: 90px; color: var(--text); background: var(--panel-2); border: 1px solid var(--border); border-radius: 6px; min-height: 28px; font-size: 11px; }
        .toolbar { display: flex; gap: 4px; padding: 3px 9px 5px; overflow-x: auto; scrollbar-width: none; -webkit-overflow-scrolling: touch; }
        .toolbar::-webkit-scrollbar, .tabs::-webkit-scrollbar, .refs::-webkit-scrollbar { display: none; }
        .toolbar button { flex: none; white-space: nowrap; font-size: 11px; }
        .toolbar button.primary { background: var(--panel-3); border-color: var(--border); color: var(--text); }
        .toolbar button.primary:hover { background: var(--panel-active); }
        .toolbar button[data-active="true"] { color: var(--text); background: var(--panel-3); border-color: var(--accent); }

        .main { display: flex; position: relative; flex: 1; min-height: 0; min-width: 0; overflow: hidden; }
        .sidebar { width: 250px; flex: none; min-width: 0; display: flex; flex-direction: column; background: var(--panel); border-right: 1px solid var(--border); }
        .sidebar-heading { display: flex; gap: 6px; align-items: center; justify-content: space-between; padding: 12px 12px 8px; color: var(--muted); font-size: 10px; font-weight: 700; letter-spacing: .11em; text-transform: uppercase; }
        .sidebar-heading button { background: transparent; min-height: 25px; border: 0; padding: 1px 5px; color: var(--muted); }
        .sidebar-search { margin: 1px 10px 10px; width: calc(100% - 20px); min-height: 33px; border: 1px solid var(--border); background: var(--panel-2); border-radius: 6px; padding: 7px 9px; color: var(--text); font-size: 12px; }
        .sidebar-search:focus { border-color: var(--accent); outline: none; }
        .tree { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding-bottom: 8px; }
        .section-title { display: flex; gap: 7px; align-items: center; padding: 8px 11px; text-transform: uppercase; letter-spacing: .06em; font-size: 10px; font-weight: 700; color: var(--muted); }
        .section-title small { font-weight: 500; opacity: .8; }
        .file-row { display: grid; grid-template-columns: 15px minmax(0, 1fr) 14px; align-items: center; gap: 7px; width: 100%; min-height: 40px; padding: 7px 10px 7px 13px; border: none !important; border-radius: 0 !important; text-align: left; background: transparent !important; }
        .file-row[data-active="true"] { background: var(--panel-2) !important; box-shadow: inset 2px 0 var(--accent); }
        .file-row:hover { background: var(--panel-2) !important; }
        .file-row:active { background: var(--panel-3) !important; }
        .file-icon { font-size: 11px; font-family: var(--mono); font-weight: 700; color: var(--muted); }
        .file-row[data-kind="css"] .file-icon { color: var(--accent); }
        .file-row[data-kind="js"] .file-icon { color: var(--yellow); }
        .file-info { overflow: hidden; display: flex; flex-direction: column; gap: 2px; }
        .file-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--text); }
        .file-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10px; color: var(--muted); }
        .file-state { text-align: right; font-size: 11px; color: var(--green); }
        .file-state[data-status="error"] { color: var(--red); }
        .file-state[data-status="loading"] { color: var(--yellow); }
        .sidebar-bottom { border-top: 1px solid var(--border); flex: none; padding: 10px; display: grid; gap: 7px; background: var(--panel); }
        .sidebar-bottom label { font-size: 10px; font-weight: 700; color: var(--muted); text-transform: uppercase; }
        .base-input-row, .open-url-row { display: flex; gap: 5px; }
        .sidebar-bottom input { min-width: 0; width: 100%; border: 1px solid var(--border); background: var(--panel-2); padding: 7px 9px; border-radius: 6px; color: var(--text); font-size: 12px; }
        .sidebar-bottom input:focus { border-color: var(--accent); outline: none; }
        .sidebar-bottom button { flex: none; padding: 0 8px; }
        .base-note { color: var(--muted); font-size: 10px; line-height: 1.45; }
        #overlay { display: none; }

        .workbench { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--bg); }
        .tabs { flex: none; display: flex; gap: 1px; overflow-x: auto; min-height: 31px; background: var(--panel); border-bottom: 1px solid var(--border); scrollbar-width: none; -webkit-overflow-scrolling: touch; }
        .tabs .tab { border: 0; border-right: 1px solid var(--border); border-radius: 0; background: var(--panel); color: var(--muted); display: flex; align-items: center; gap: 7px; min-width: 108px; max-width: 210px; white-space: nowrap; padding: 7px 12px; min-height: 31px; }
        .tabs .tab:hover { background: var(--panel-2); color: var(--text); }
        .tabs .tab[data-active="true"] { background: var(--bg); color: var(--text); box-shadow: inset 0 2px var(--accent); }
        .tab .tab-name { overflow: hidden; text-overflow: ellipsis; font-size: 12px; }
        .tab .tab-close { font-size: 14px; opacity: .65; line-height: 1; padding: 3px 5px; margin-right: -5px; border-radius: 4px; }
        .tab .tab-close:hover { background: var(--panel-3); opacity: 1; }
        .refs { min-height: 29px; max-height: 35px; display: flex; gap: 5px; align-items: center; flex: none; padding: 4px 9px; border-bottom: 1px solid var(--border); background: var(--panel); overflow-x: auto; scrollbar-width: none; -webkit-overflow-scrolling: touch; }
        .refs-label { font-size: 10px; font-weight: 700; color: var(--muted); white-space: nowrap; }
        .refs button { flex: none; min-height: 26px; padding: 3px 8px; font: 11px var(--mono); color: var(--text); background: var(--panel-2); border-color: var(--border); }
        .refs button:hover { background: var(--panel-3); border-color: var(--muted); }
        .refs .no-refs { font-size: 11px; color: var(--muted); white-space: nowrap; }

        #inspector-dom { min-height: 100%; color: var(--text); }
        .dom-tools { display: flex; gap: 5px; align-items: center; padding: 8px; position: sticky; top: 0; background: var(--panel); z-index: 3; border-bottom: 1px solid var(--border); }
        .dom-tools input { min-width: 0; flex: 1; border: 1px solid var(--border); background: var(--panel-2); color: var(--text); border-radius: 6px; padding: 7px 9px; font-size: 12px; }
        .dom-tools button { background: var(--panel-2); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 7px 9px; }
        #dom-count { font-size: 10px; color: var(--accent); white-space: nowrap; }
        #dom-tree { padding: 8px 0; overflow: auto; max-height: 65vh; font: 12px/1.6 var(--mono); }
        .dom-row { display: flex; align-items: baseline; gap: 3px; white-space: nowrap; min-height: 24px; padding: 2px 8px; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; text-align: left; max-width: none; border-radius: 4px; }
        .dom-row[data-selected="true"] { background: var(--panel-3); color: var(--text); }
        .dom-row:hover { background: var(--panel-2); }
        .dom-caret { display: inline-block; width: 16px; color: var(--accent); flex: none; }
        .dom-tag { color: var(--accent); }
        .dom-attr { color: var(--yellow); }
        .dom-string { color: var(--green); }
        .dom-punc { color: var(--muted); }
        .dom-comment { color: var(--muted); font-style: italic; }
        .dom-children { margin-left: 15px; border-left: 1px solid var(--border); }
        #dom-details { border-top: 1px solid var(--border); background: var(--panel); padding: 10px; overflow-wrap: anywhere; white-space: pre-wrap; font: 11px/1.5 var(--mono); color: var(--text); }
        #dom-details button { background: var(--panel-2); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 10px; margin-top: 7px; }
        #dom-details button:hover { background: var(--panel-3); }
        .inspector-nav { display: flex; gap: 4px; overflow: auto; padding: 5px 8px; background: var(--panel); border-bottom: 1px solid var(--border); flex: none; }
        .inspector-nav button { flex: none; background: var(--panel-2); border: 1px solid var(--border); color: var(--muted); border-radius: 6px; font-size: 11px; padding: 6px 9px; }
        .inspector-nav button:hover { color: var(--text); background: var(--panel-3); }
        .inspector-nav button[aria-pressed="true"] { background: var(--panel-3); color: var(--text); border-color: var(--accent); }
        #inspector-output { flex: 1; min-height: 0; overflow: auto; font: 12px/1.5 var(--mono); background: var(--bg); color: var(--text); }
        #inspector-output details { border-bottom: 1px solid var(--border); padding: 9px; overflow-wrap: anywhere; background: var(--panel); }
        #inspector-output summary { color: var(--accent); cursor: pointer; }
        #inspector-output pre { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--muted); margin: 6px 0 0; }

        .editor-area { flex: 1; position: relative; min-width: 0; min-height: 0; }
        #editor, #fallback { display: block; width: 100%; height: 100%; overflow: hidden; }
        #fallback { resize: none; border: 0; padding: 12px 12px 30px; background: var(--bg); color: var(--text); outline: none; font: 13px/1.58 var(--mono); tab-size: 2; white-space: pre-wrap; overflow-wrap: anywhere; overflow-y: auto; -webkit-overflow-scrolling: touch; }
        #fallback[data-nowrap="true"] { white-space: pre; overflow-wrap: normal; overflow-x: auto; }

        .cm-editor { height: 100%; width: 100%; font-size: 13px; min-width: 0; }
        .cm-scroller { height: 100%; overflow-x: auto !important; overflow-y: auto !important; line-height: 1.58; font-family: var(--mono) !important; -webkit-overflow-scrolling: touch; }
        .cm-content { padding: 10px 0 40px; min-width: max-content; caret-color: var(--accent) !important; }
        .cm-gutters { flex-shrink: 0; background: var(--panel) !important; color: var(--muted) !important; border-right: 1px solid var(--border) !important; }
        .cm-foldGutter { width: 21px; font-size: 16px; color: var(--muted); }
        .cm-foldGutter .cm-gutterElement { min-width: 20px; cursor: pointer; touch-action: manipulation; }
        .cm-activeLine, .cm-activeLineGutter { background: var(--panel-2) !important; }
        .cm-selectionBackground { background: var(--panel-3) !important; }
        .cm-resource-link { color: var(--accent) !important; text-decoration: underline dotted var(--muted) 1px; text-underline-offset: 3px; cursor: pointer; }
        .cm-resource-link:hover { background: var(--panel-2); text-decoration-style: solid; }

        .footer { flex: none; display: flex; align-items: center; gap: 9px; justify-content: space-between; min-height: 30px; padding: 5px 11px calc(5px + env(safe-area-inset-bottom, 0px)); border-top: 1px solid var(--border); background: var(--panel); color: var(--muted); font-size: 10px; font-variant-numeric: tabular-nums; }
        #status { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        #position { flex: none; white-space: nowrap; }
        #toast { position: fixed; z-index: 30; left: 50%; bottom: calc(49px + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%); max-width: calc(100vw - 20px); padding: 10px 14px; border: 1px solid var(--border); border-radius: 8px; background: var(--panel-3); color: var(--text); font-size: 12px; text-align: center; box-shadow: 0 8px 30px rgba(0,0,0,0.5); opacity: 0; pointer-events: none; transition: opacity .15s; }
        #toast[data-show="true"] { opacity: 1; }
        .empty-tree { padding: 8px 14px 16px; color: var(--muted); font-size: 11px; line-height: 1.5; }

        .search-results { flex: none; height: 138px; overflow: auto; position: relative; background: var(--panel); border-bottom: 1px solid var(--border); overscroll-behavior: contain; }
        .search-results-inner { position: relative; width: 100%; }
        .search-result { position: absolute; left: 0; right: 0; height: 32px; display: flex; gap: 9px; align-items: center; border: 0; border-bottom: 1px solid var(--border); background: transparent; color: var(--text); text-align: left; padding: 0 12px; font: 11px var(--mono); }
        .search-result[data-active="true"] { background: var(--panel-3); color: var(--text); border-left: 2px solid var(--accent); }
        .search-result-line { color: var(--accent); flex: none; min-width: 48px; }
        .search-result-snippet { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--muted); }
        .search-panel { flex: none; padding: 7px 9px; gap: 5px; align-items: center; flex-wrap: wrap; background: var(--panel); border-bottom: 1px solid var(--border); display: flex; }
        .search-input { flex: 1 1 125px; min-width: 80px; max-width: 100%; height: 30px; border: 1px solid var(--border); border-radius: 6px; background: var(--panel-2); color: var(--text); padding: 4px 9px; font-size: 14px; outline: none; }
        .search-input:focus { border-color: var(--accent); }
        .search-count { color: var(--muted); font: 11px var(--mono); white-space: nowrap; min-width: 37px; text-align: center; }
        .search-action { min-height: 28px; padding: 3px 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--panel-2); color: var(--text); font-size: 12px; }
        .search-action:hover { background: var(--panel-3); border-color: var(--muted); }
        .search-action[aria-pressed="true"] { background: var(--panel-3); color: var(--text); border-color: var(--accent); }
        .search-action:disabled { opacity: .4; }
        .cm-search-match { background: rgba(234, 179, 8, 0.15); border-bottom: 1px solid var(--yellow); }
        .cm-search-current { background: rgba(59, 130, 246, 0.3) !important; outline: 1px solid var(--accent); border-radius: 2px; }
        .cm-editor .cm-line { padding-right: 8px; }
        .cm-editor:not(.cm-focused) .cm-selectionBackground { background: var(--panel-2) !important; }

        @media(max-width:390px) { .search-panel { gap:3px; padding:5px; } .search-action { padding:3px 6px; } }
        @media (max-width: 739px) {
          .sidebar { position: absolute; top: 0; bottom: 0; left: 0; z-index: 12; width: min(86vw, 330px); transform: translateX(-101%); transition: transform .18s ease; box-shadow: 10px 0 30px rgba(0,0,0,0.6); }
          .rod-workspace.sidebar-open .sidebar { transform: translateX(0); }
          #overlay { position: absolute; z-index: 11; inset: 0; background: rgba(0,0,0,0.6); }
          .rod-workspace.sidebar-open #overlay { display: block; }
          .titlebar { gap: 5px; }
          .brand-name { font-size: 12px; }
          #crumb { display: none; }
          .language { max-width: 106px; }
        }
        @media (min-width: 740px) { #explorer-toggle { display: none; } }
        @media (prefers-reduced-motion: reduce) { .sidebar, #toast { transition: none; } }
      `}</style>

      {/* HEADER / TOPBAR */}
      <header className="topbar">
        <div className="titlebar">
          <button
            id="explorer-toggle"
            type="button"
            className="icon-button"
            aria-label="Abrir arquivos"
            aria-pressed={sidebarOpen}
            onClick={() => setSidebarOpen((prev) => !prev)}
          >
            ☰
          </button>
          <div className="brand">
            <span className="brand-mark">{'{ }'}</span>
            <span className="brand-name">Rod Code</span>
            <span id="crumb">
              {activeFile.url || (explicitBase ? shortOrigin(explicitBase) : 'Mini Workspace')}
            </span>
          </div>
          <label className="visually-hidden" htmlFor="language">
            Linguagem
          </label>
          <select
            id="language"
            className="language"
            aria-label="Linguagem"
            value={activeFile.lang}
            onChange={handleLanguageChange}
          >
            <option value="auto">Automático</option>
            <option value="html">HTML</option>
            <option value="javascript">JavaScript</option>
            <option value="typescript">TypeScript</option>
            <option value="css">CSS</option>
            <option value="json">JSON</option>
            <option value="markdown">Markdown</option>
            <option value="text">Texto</option>
          </select>
        </div>

        <nav className="toolbar" aria-label="Ações">
          <button
            type="button"
            onClick={() => {
              setSearchOpen(true);
              window.setTimeout(() => {
                searchInputRef.current?.focus({ preventScroll: true });
                searchInputRef.current?.select();
              }, 10);
            }}
          >
            ⌕ Buscar
          </button>
          <button
            type="button"
            className="primary"
            disabled={isFormatting}
            onClick={handleFormatCode}
          >
            {isFormatting ? 'Formatando…' : '✦ Prettier'}
          </button>
          <button
            type="button"
            data-active={String(wordWrap)}
            aria-pressed={wordWrap}
            onClick={handleToggleWrap}
          >
            ↵ Wrap
          </button>
          <button
            type="button"
            onClick={() => cmViewRef.current && foldAll(cmViewRef.current)}
          >
            ⌄ Recolher
          </button>
          <button
            type="button"
            onClick={() => cmViewRef.current && unfoldAll(cmViewRef.current)}
          >
            › Expandir
          </button>
          <button type="button" onClick={handleCopyCode}>
            Copiar
          </button>
          <button type="button" onClick={handleCopyLink}>
            Copiar link
          </button>
          <button type="button" onClick={() => fileInputRef.current?.click()}>
            Abrir arquivo
          </button>
          <button type="button" onClick={handleSaveFile}>
            Salvar
          </button>
        </nav>
      </header>

      {/* MAIN WORKSPACE */}
      <main className="main">
        {/* SIDEBAR EXPLORER */}
        <aside className="sidebar" aria-label="Explorador de arquivos">
          <div className="sidebar-heading">
            <span>
              Explorador <span>({filesMap.size})</span>
            </span>
            <button
              type="button"
              title="Fechar explorador"
              onClick={() => setSidebarOpen(false)}
            >
              ✕
            </button>
          </div>
          <input
            className="sidebar-search"
            type="search"
            placeholder="Filtrar arquivos…"
            aria-label="Filtrar arquivos"
            value={fileFilter}
            onChange={(e) => setFileFilter(e.target.value)}
          />
          <div className="tree">
            {groupedTree.length === 0 ? (
              <p className="empty-tree">
                {fileFilter.trim()
                  ? 'Nenhum arquivo encontrado.'
                  : 'Adicione <script src> ou <link rel=stylesheet> ao HTML para descobrir arquivos.'}
              </p>
            ) : (
              groupedTree.map((group) => (
                <React.Fragment key="{group.kind}">
                  <div className="section-title">
                    {group.name}
                    <small> {group.files.length}</small>
                  </div>
                  {group.files.map((file) => (
                    <button
                      key={file.id}
                      type="button"
                      className="file-row"
                      data-kind={file.id === ROOT_ID ? 'html' : file.kind}
                      data-active={String(file.id === activeId)}
                      title={file.url || 'Arquivo principal'}
                      aria-label={`${file.name} ${file.status}`}
                      onClick={() => {
                        switchFile(file.id);
                        if (file.status === 'error') {
                          showToast(`Falha ao carregar: ${file.error}`);
                        }
                        setSidebarOpen(false);
                      }}
                    >
                      <span className="file-icon">
                        {file.id === ROOT_ID ? '<>' : file.kind === 'css' ? '#' : 'JS'}
                      </span>
                      <span className="file-info">
                        <span className="file-name">
                          {file.name}
                          {file.dirty ? ' •' : ''}
                        </span>
                        <span className="file-path">
                          {file.id === ROOT_ID
                            ? 'Local · Shortcuts / Base64'
                            : shortOrigin(file.url)}
                        </span>
                      </span>
                      <span
                        className="file-state"
                        data-status={file.status}
                        title={file.status === 'error' ? file.error : undefined}
                      >
                        {file.status === 'loading'
                          ? '◌'
                          : file.status === 'error'
                          ? '!'
                          : file.status === 'loaded'
                          ? '✓'
                          : '·'}
                      </span>
                    </button>
                  ))}
                </React.Fragment>
              ))
            )}
          </div>

          <div className="sidebar-bottom">
            <label htmlFor="base-url">URL base para caminhos relativos</label>
            <div className="base-input-row">
              <input
                id="base-url"
                type="url"
                spellCheck={false}
                placeholder="[https://site.com/pagina.html](https://site.com/pagina.html)"
                value={baseUrlInput}
                onChange={(e) => setBaseUrlInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSetBaseUrl()}
              />
              <button type="button" onClick={handleSetBaseUrl}>
                OK
              </button>
            </div>
            <div className="base-note">
              Use a URL original do HTML. Recursos externos precisam permitir CORS para leitura no
              editor.
            </div>
            <label htmlFor="url-input">Abrir HTML por URL (CORS)</label>
            <div className="open-url-row">
              <input
                id="url-input"
                type="url"
                spellCheck={false}
                placeholder="[https://site.com/index.html](https://site.com/index.html)"
                value={openUrlInput}
                onChange={(e) => setOpenUrlInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && openHtmlUrl(openUrlInput)}
              />
              <button type="button" onClick={() => openHtmlUrl(openUrlInput)}>
                Abrir
              </button>
            </div>
            <button
              type="button"
              style={{ width: '100%', minHeight: '32px' }}
              onClick={handleReloadAssets}
            >
              ↻ Recarregar JS/CSS
            </button>
          </div>
        </aside>

        <div id="overlay" aria-hidden="true" onClick={() => setSidebarOpen(false)} />

        {/* WORKBENCH */}
        <section className="workbench" aria-label="Mini editor VS Code">
          {/* INSPECTOR NAVIGATION */}
          <nav className="inspector-nav" aria-label="Painéis de diagnóstico">
            <button
              type="button"
              aria-pressed={inspectorTab === 'dom'}
              onClick={() => setInspectorTab('dom')}
            >
              ◇ DOM
            </button>
            <button
              type="button"
              aria-pressed={inspectorTab === 'source'}
              onClick={() => {
                setInspectorTab('source');
                window.setTimeout(() => cmViewRef.current?.requestMeasure(), 0);
              }}
            >
              ⌘ Source
            </button>
            <button
              type="button"
              aria-pressed={inspectorTab === 'network'}
              onClick={() => setInspectorTab('network')}
            >
              ⇄ Network <span>{networkEvents.length}</span>
            </button>
            <button
              type="button"
              aria-pressed={inspectorTab === 'console'}
              onClick={() => setInspectorTab('console')}
            >
              ▣ Console <span>{consoleEvents.length}</span>
            </button>
            <button
              type="button"
              aria-pressed={inspectorTab === 'diagnostics'}
              onClick={() => setInspectorTab('diagnostics')}
            >
              ⚙ Diagnóstico
            </button>
          </nav>

          {/* INSPECTOR PANELS (DOM / NETWORK / CONSOLE / DIAGNOSTICS) */}
          {inspectorTab !== 'source' && (
            <div id="inspector-output">
              {inspectorTab === 'dom' && (
                <section id="inspector-dom">
                  <div className="dom-tools">
                    <input
                      type="search"
                      placeholder="Buscar CSS selector ou texto…"
                      autoComplete="off"
                      value={domQuery}
                      onChange={(e) => setDomQuery(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!window.opener) {
                          showToast('Abra pelo dock da página original.');
                          return;
                        }
                        window.opener.postMessage({ rodInspector: 1, kind: 'pick' }, '*');
                      }}
                    >
                      ⌖ Pick
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const code = cmViewRef.current
                          ? cmViewRef.current.state.doc.toString()
                          : activeFile.content;
                        loadDomTree(code);
                      }}
                    >
                      ↻
                    </button>
                    <span id="dom-count">
                      {domSearchMatches ? `${domSearchMatches.length} resultados` : domNodeCount}
                    </span>
                  </div>

                  <div id="dom-tree" role="tree" aria-label="Árvore DOM">
                    {domSearchMatches ? (
                      domSearchMatches.map((node, i) => (
                        <DomTreeItem expandedSet="{domExpandedNodes}" key="{i}" node="{node}" onSelect="{setDomSelectedNode}" onToggle="{(targetNode)" selectedNode="{domSelectedNode}"> {
                            setDomExpandedNodes((prev) => {
                              const next = new Set(prev);
                              if (next.has(targetNode)) next.delete(targetNode);
                              else next.add(targetNode);
                              return next;
                            });
                          }}
                        />
                      ))
                    ) : domDoc?.documentElement ? (
                      <DomTreeItem expandedSet="{domExpandedNodes}" node="{domDoc.documentElement}" onSelect="{setDomSelectedNode}" onToggle="{(targetNode)" selectedNode="{domSelectedNode}"> {
                          setDomExpandedNodes((prev) => {
                            const next = new Set(prev);
                            if (next.has(targetNode)) next.delete(targetNode);
                            else next.add(targetNode);
                            return next;
                          });
                        }}
                      />
                    ) : null}
                  </div>

                  {domSelectedNode && (
                    <div id="dom-details" aria-live="polite">
                      <div>{domCssPath(domSelectedNode) || domSelectedNode.nodeName}</div>
                      {domSelectedNode.nodeType === 1 && (
                        <>
                          <pre>
                            {Array.from(domSelectedNode.attributes)
                              .map((a) => `${a.name}="${a.value}"`)
                              .join('\n')}
                          </pre>
                          <button
                            type="button"
                            onClick={() => {
                              setInspectorTab('source');
                              const raw = cmViewRef.current
                                ? cmViewRef.current.state.doc.toString()
                                : activeFile.content;
                              const serialized = domSelectedNode.outerHTML;
                              const marker = `<${domSelectedNode.localName}`;
                              let at =
                                serialized && serialized.length < 100000
                                  ? raw.indexOf(serialized)
                                  : -1;
                              if (at < 0) at = raw.indexOf(marker);
                              if (at >= 0 && cmViewRef.current) {
                                cmViewRef.current.dispatch({
                                  selection: { anchor: at, head: at + marker.length },
                                  scrollIntoView: true,
                                });
                                cmViewRef.current.focus();
                              }
                            }}
                          >
                            Abrir no Source ↗
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </section>
              )}

              {inspectorTab === 'network' && (
                <div id="inspector-network">
                  {networkEvents.map((entry, idx) => (
                    <details key={idx}>
                      <summary>
                        {`${entry.method || 'GET'} ${entry.status ?? '…'} ${entry.url || ''}`}
                      </summary>
                      <pre>{JSON.stringify(entry, null, 2)}</pre>
                    </details>
                  ))}
                </div>
              )}

              {inspectorTab === 'console' && (
                <div id="inspector-console">
                  {consoleEvents.map((entry, idx) => (
                    <details key={idx}>
                      <summary>{`${entry.level || 'log'} · ${entry.time || ''}`}</summary>
                      <pre>{JSON.stringify(entry, null, 2)}</pre>
                    </details>
                  ))}
                </div>
              )}

              {inspectorTab === 'diagnostics' && (
                <pre id="inspector-diagnostics" style={{ padding: '12px' }}>
                  {diagnosticsData
                    ? JSON.stringify(diagnosticsData, null, 2)
                    : 'Aguardando snapshot do Rod Inspector…'}
                </pre>
              )}
            </div>
          )}

          {/* SOURCE CODE VIEW */}
          {inspectorTab === 'source' && (
            <>
              {/* FILE TABS */}
              <div className="tabs" role="tablist" aria-label="Arquivos abertos">
                {openTabs.map((id) => {
                  const file = filesMap.get(id);
                  if (!file) return null;
                  const isActive = id === activeId;
                  return (
                    <button
                      key={id}
                      type="button"
                      className="tab"
                      data-active={String(isActive)}
                      role="tab"
                      aria-selected={isActive}
                      title={file.url || file.name}
                      onClick={() => switchFile(id)}
                    >
                      <span
                        style={{
                          color:
                            file.id === ROOT_ID
                              ? 'var(--green)'
                              : file.kind === 'css'
                              ? 'var(--accent)'
                              : 'var(--yellow)',
                        }}
                      >
                        {file.id === ROOT_ID ? '◇' : file.kind === 'css' ? '#' : 'JS'}
                      </span>
                      <span className="tab-name">
                        {file.name}
                        {file.dirty ? ' •' : ''}
                      </span>
                      {id !== ROOT_ID && (
                        <span
                          className="tab-close"
                          title="Fechar aba"
                          onClick={(e) => closeTab(id, e)}
                        >
                          ×
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* CLICKABLE REFERENCES BAR */}
              <div className="refs" aria-label="Referências clicáveis">
                <span className="refs-label">LINKS</span>
                {!activeFile?.refs?.length ? (
                  <span className="no-refs">Sem arquivos vinculados neste código</span>
                ) : (
                  activeFile.refs.slice(0, 40).map((ref) => (
                    <button
                      key={`${ref.from}:${ref.url}`}
                      type="button"
                      title={ref.url}
                      onClick={() => openReference(ref)}
                    >
                      ↗ {ref.raw}
                    </button>
                  ))
                )}
              </div>

              {/* SEARCH PANEL */}
              {searchOpen && (
                <div className="search-panel" role="search" aria-label="Buscar no código">
                  <input
                    ref={searchInputRef}
                    className="search-input"
                    type="search"
                    placeholder="Buscar no arquivo…"
                    aria-label="Texto a buscar"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        goToSearchResult(searchIndex + (e.shiftKey ? -1 : 1));
                      }
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        setSearchOpen(false);
                        setSearchResultsOpen(false);
                        cmViewRef.current?.focus();
                      }
                    }}
                  />
                  <span className="search-count" aria-live="polite">
                    {searchError ||
                      `${Math.max(0, searchIndex + 1)}/${searchMatches.length}${
                        searchMatches.length >= 20000 ? '+' : ''
                      }`}
                  </span>
                  <button
                    className="search-action"
                    type="button"
                    title="Anterior"
                    aria-label="Resultado anterior"
                    disabled={!searchMatches.length}
                    onClick={() => goToSearchResult(searchIndex - 1)}
                  >
                    ↑
                  </button>
                  <button
                    className="search-action"
                    type="button"
                    title="Próximo"
                    aria-label="Próximo resultado"
                    disabled={!searchMatches.length}
                    onClick={() => goToSearchResult(searchIndex + 1)}
                  >
                    ↓
                  </button>
                  <button
                    className="search-action"
                    type="button"
                    aria-pressed={searchCaseSensitive}
                    title="Diferenciar maiúsculas"
                    onClick={() => setSearchCaseSensitive((v) => !v)}
                  >
                    Aa
                  </button>
                  <button
                    className="search-action"
                    type="button"
                    aria-pressed={searchRegex}
                    title="Expressão regular"
                    onClick={() => setSearchRegex((v) => !v)}
                  >
                    .*
                  </button>
                  <button
                    className="search-action"
                    type="button"
                    aria-pressed={searchResultsOpen}
                    title="Lista virtualizada de resultados"
                    onClick={() => {
                      const next = !searchResultsOpen;
                      setSearchResultsOpen(next);
                      if (next) {
                        window.requestAnimationFrame(() => {
                          virtualizer.scrollToIndex(searchIndex < 0 ? 0 : searchIndex, {
                            align: 'center',
                          });
                        });
                      }
                    }}
                  >
                    ☷
                  </button>
                  <button
                    className="search-action"
                    type="button"
                    aria-label="Fechar busca"
                    onClick={() => {
                      setSearchOpen(false);
                      setSearchResultsOpen(false);
                      cmViewRef.current?.focus();
                    }}
                  >
                    ✕
                  </button>
                </div>
              )}

              {/* VIRTUALIZED SEARCH RESULTS */}
              {searchOpen && searchResultsOpen && (
                <div
                  ref={searchResultsScrollRef}
                  className="search-results"
                  aria-label="Resultados da busca"
                >
                  <div
                    className="search-results-inner"
                    style={{ height: `${virtualizer.getTotalSize()}px` }}
                  >
                    {virtualizer.getVirtualItems().map((item) => {
                      const match = searchMatches[item.index];
                      if (!match) return null;
                      const doc = cmViewRef.current?.state.doc;
                      const line = doc ? doc.lineAt(match.from) : null;
                      const lineNumber = line
                        ? line.number
                        : activeFile.content.slice(0, match.from).split('\n').length;
                      const start = line
                        ? line.from
                        : activeFile.content.lastIndexOf('\n', match.from - 1) + 1;
                      const end = line
                        ? line.to
                        : activeFile.content.indexOf('\n', match.to) < 0
                        ? activeFile.content.length
                        : activeFile.content.indexOf('\n', match.to);
                      const snippet = activeFile.content
                        .slice(start, Math.min(end, start + 220))
                        .trim();

                      return (
                        <button
                          key={item.key}
                          type="button"
                          className="search-result"
                          style={{ transform: `translateY(${item.start}px)` }}
                          data-active={String(item.index === searchIndex)}
                          onClick={() => goToSearchResult(item.index)}
                        >
                          <span className="search-result-line">L{lineNumber}</span>
                          <span className="search-result-snippet">{snippet}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* EDITOR CONTAINER */}
              <div className="editor-area">
                <div
                  id="editor"
                  ref={editorContainerRef}
                  aria-label="CodeMirror 6"
                  style={{ display: editorMode === 'cm6' ? 'block' : 'none' }}
                  data-nowrap={String(!wordWrap)}
                />
                <textarea
                  id="fallback"
                  ref={fallbackTextareaRef}
                  aria-label="Editor básico de código"
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  autoComplete="off"
                  style={{ display: editorMode === 'fallback' ? 'block' : 'none' }}
                  data-nowrap={String(!wordWrap)}
                  value={activeFile.content}
                  onChange={(e) => {
                    const val = e.target.value;
                    setFilesMap((prev) => {
                      const next = new Map(prev);
                      const current = next.get(activeId);
                      if (current) next.set(activeId, { ...current, content: val, dirty: true });
                      return next;
                    });
                    scheduleScan(activeId, val, false);
                  }}
                  onSelect={(e) => {
                    const left = e.target.value.slice(0, e.target.selectionStart || 0).split('\n');
                    setCursorPos({ line: left.length, col: left.at(-1).length + 1 });
                  }}
                />
              </div>
            </>
          )}
        </section>
      </main>

      {/* FOOTER */}
      <footer className="footer">
        <span id="status" role="status">
          {`${activeFile.name} · ${lineCount} linhas · ${activeFile.content.length.toLocaleString(
            'pt-BR'
          )} caracteres · ${editorMode === 'cm6' ? 'CM6' : 'modo texto'}${
            activeFile.status === 'loading' || activeFile.status === 'queued'
              ? ' · Carregando…'
              : activeFile.status === 'error'
              ? ` · Erro: ${activeFile.error}`
              : ''
          }`}
        </span>
        <span id="position">{`Ln ${cursorPos.line}, Col ${cursorPos.col}`}</span>
      </footer>

      {/* TOAST & HIDDEN FILE INPUT */}
      <div id="toast" role="status" aria-live="polite" data-show={String(toastVisible)}>
        {toastMsg}
      </div>
      <input
        ref={fileInputRef}
        type="file"
        hidden
        accept=".txt,.js,.jsx,.ts,.tsx,.mjs,.cjs,.json,.css,.html,.htm,.md,.xml,text/*"
        onChange={handleOpenLocalFile}
      />
    </div>
  );
}
