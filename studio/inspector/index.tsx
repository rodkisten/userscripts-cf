import { Drawer } from "vaul";
import {
  ArrowLeft,
  PanelLeft,
  Code2,
  Network,
  Terminal,
  Activity,
  Settings,
  GitBranch,
  Search,
  Wand2,
  WrapText,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Link2,
  FolderOpen,
  Download,
} from "lucide-react";
import { ObjectInspector } from "@/runtime/react-ui/uai/object-inspector";
import { structureDocument, reconcileStructure } from "@/shared/inspector/structure";
import { readPayload } from "@/shared/inspector/protocol";
import { Input } from "@/runtime/react-ui/uai/input";
import { WorkspaceButton } from "./WorkspaceButton";
import { ActivityPanels } from "./ActivityPanels";
import { useProjectState } from "./useProjectState";
import workspaceCss from "./workspace.css?inline";
import {
  customHighlightStyle,
  getLanguageExtension,
  refreshDecorationEffect,
  searchRefreshEffect,
} from "./editor";
import { VirtualDomTree } from "./VirtualDomTree";
import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Annotation, Compartment, EditorState, Transaction } from "@codemirror/state";
import {
  EditorView,
  lineNumbers,
  highlightActiveLineGutter,
  highlightSpecialChars,
  drawSelection,
  highlightActiveLine,
  keymap,
  ViewPlugin,
  Decoration,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  foldGutter,
  foldKeymap,
  foldAll,
  unfoldAll,
  bracketMatching,
  indentOnInput,
} from "@codemirror/language";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import {
  autocompletion,
  completionKeymap,
  closeBrackets,
  closeBracketsKeymap,
} from "@codemirror/autocomplete";
import { Virtualizer, observeElementRect, observeElementOffset, elementScroll } from "@tanstack/virtual-core";

// ============================================================================
// CONSTANTS & PURE HELPERS (Functional Core)
// ============================================================================

const ROOT_ID = "__root__";
const remoteSourceUpdate = Annotation.define<boolean>();
const LIMITS = { files: 80, depth: 3, bytes: 2500000, timeout: 16000, concurrent: 4 };
const PRETTIER_BASE = "https://unpkg.com/prettier@3.6.2";
const EXT_FOR = {
  javascript: "js",
  typescript: "ts",
  html: "html",
  css: "css",
  json: "json",
  markdown: "md",
  text: "txt",
};

const prettierLoads = new Map();

function loadScript(url) {
  if (!prettierLoads.has(url)) {
    prettierLoads.set(
      url,
      new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = url;
        script.async = true;
        script.onload = resolve;
        script.onerror = () => reject(new Error(`Falha no carregamento de ${url}`));
        document.head.appendChild(script);
      }),
    );
  }
  return prettierLoads.get(url);
}

import {
  decodeBase64Utf8,
  encodeBase64UrlUtf8,
  parseHash,
  detectLanguage,
  langFromName,
  resolveLanguage,
  safeHttpUrl,
  filenameFromUrl,
  shortOrigin,
  htmlBase,
  referencesFor,
  domCssPath,
  domPath,
  domByPath,
} from "./helpers";

// ============================================================================
// CODEMIRROR EXTENSIONS & THEME
// ============================================================================

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

// ============================================================================
// MAIN APPLICATION COMPONENT
// ============================================================================

export default function RodCodeWorkspace({ onBack }: { onBack?: () => void }) {
  const defaultBaseUrl = useMemo(() => window.location.href.split("#")[0], []);

  const {
    filesMap,
    setFilesMap,
    openTabs,
    setOpenTabs,
    activeId,
    setActiveId,
    explicitBase,
    setExplicitBase,
    fileFilter,
    setFileFilter,
    baseUrlInput,
    setBaseUrlInput,
    openUrlInput,
    setOpenUrlInput,
  } = useProjectState(defaultBaseUrl, ROOT_ID);
  // Editor & UI State
  const [wordWrap, setWordWrap] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isFormatting, setIsFormatting] = useState(false);
  const [toastMsg, setToastMsg] = useState("");
  const [toastVisible, setToastVisible] = useState(false);
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const [editorMode, setEditorMode] = useState("cm6"); // 'cm6' | 'fallback'

  // Search State
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchResultsOpen, setSearchResultsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [searchRegex, setSearchRegex] = useState(false);
  const [searchMatches, setSearchMatches] = useState([]);
  const [searchIndex, setSearchIndex] = useState(-1);
  const [searchError, setSearchError] = useState("");

  // Inspector State
  const [inspectorTab, setInspectorTab] = useState("source"); // 'dom' | 'source' | 'network' | 'console' | 'diagnostics'
  const [networkEvents, setNetworkEvents] = useState([]);
  const [consoleEvents, setConsoleEvents] = useState([]);
  const [runtimeEvents, setRuntimeEvents] = useState([]);
  const [eventsPaused, setEventsPaused] = useState(false);
  const eventsPausedRef = useRef(false);
  const toggleEvents = () => {
    eventsPausedRef.current = !eventsPausedRef.current;
    setEventsPaused(eventsPausedRef.current);
  };
  const [diagnosticsData, setDiagnosticsData] = useState(null);
  const [transportMetrics, setTransportMetrics] = useState(null);
  const lastContact = useRef(0);
  const [connection, setConnection] = useState("waiting");

  // DOM Inspector State
  const [domDoc, setDomDoc] = useState<Document | null>(null);
  const [domQuery, setDomQuery] = useState("");
  const [remoteSelection, setRemoteSelection] = useState(null);
  const openerOriginRef = useRef("");
  const remoteDocRef = useRef<Document | null>(null);
  const [domRevision, setDomRevision] = useState(0);
  const domDocRef = useRef(domDoc);
  domDocRef.current = domDoc;
  const [domSelectedNode, setDomSelectedNode] = useState<Node | null>(null);
  const [domExpandedNodes, setDomExpandedNodes] = useState<Set<Node>>(() => new Set<Node>());
  const [domNodeCount, setDomNodeCount] = useState("0 nós");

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
  const abortControllersRef = useRef(new Set<AbortController>());
  const scanTimersRef = useRef(new Map());
  const toastTimerRef = useRef(0);
  const inspectorSessionRef = useRef("");
  const lastReceivedHashRef = useRef("");

  const activeFile = filesMap.get(activeId) || {
    id: ROOT_ID,
    name: "index.html",
    kind: "root",
    url: "",
    source: "local",
    lang: "auto",
    content: "",
    refs: [],
    status: "loaded",
    depth: 0,
    dirty: false,
    selection: 0,
    scrollTop: 0,
    error: "",
  };

  // Toast helper
  const showToast = useCallback((message) => {
    window.clearTimeout(toastTimerRef.current);
    setToastMsg(
      typeof message === "string" ? message : message?.message || message?.title || "Inspector notification",
    );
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
        if (current) next.set(file.id, { ...current, status: "loading", error: "" });
        return next;
      });

      const controller = new AbortController();
      abortControllersRef.current.add(controller);
      const timeout = window.setTimeout(() => controller.abort(), LIMITS.timeout);

      try {
        const response = await fetch(file.url, {
          method: "GET",
          mode: "cors",
          credentials: "omit",
          cache: "default",
          redirect: "follow",
          signal: controller.signal,
          headers: { Accept: "text/plain, text/javascript, text/css, text/html, */*;q=0.6" },
        });
        if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
        const length = Number(response.headers.get("content-length") || "0");
        if (length > LIMITS.bytes)
          throw new Error(`Arquivo maior que ${Math.round(LIMITS.bytes / 1000000)} MB`);
        const code = await response.text();
        if (code.length > LIMITS.bytes) throw new Error("Arquivo muito grande para abrir");
        if (version !== projectVersionRef.current) return;

        setFilesMap((prev) => {
          const next = new Map(prev);
          const current = next.get(file.id);
          if (!current || current.generation !== version) return prev;
          const updated = {
            ...current,
            content: current.dirty ? current.content : code,
            status: "loaded",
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
              source: "remote",
              kind: ref.kind,
              lang: langFromName(ref.url, ref.kind === "css" ? "css" : "javascript"),
              content: "",
              refs: [],
              status: "queued",
              depth: updated.depth + 1,
              dirty: false,
              selection: 0,
              scrollTop: 0,
              error: "",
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
          error?.name === "AbortError"
            ? "Tempo limite de leitura excedido"
            : error instanceof TypeError
              ? "Rede ou CORS: servidor não permite leitura cross-origin"
              : String(error?.message || error);

        setFilesMap((prev) => {
          const next = new Map(prev);
          const current = next.get(file.id);
          if (current) next.set(file.id, { ...current, status: "error", error: errorMsg });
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
      if (!file || file.status !== "queued" || task.version !== projectVersionRef.current) continue;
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
            source: "remote",
            kind: ref.kind,
            lang: langFromName(ref.url, ref.kind === "css" ? "css" : "javascript"),
            content: "",
            refs: [],
            status: "queued",
            depth: target.depth + 1,
            dirty: false,
            selection: 0,
            scrollTop: 0,
            error: "",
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
    [defaultBaseUrl, runFetchQueue],
  );

  const scheduleScan = useCallback(
    (fileId, content, immediate = false) => {
      window.clearTimeout(scanTimersRef.current.get(fileId));
      scanTimersRef.current.set(
        fileId,
        window.setTimeout(
          () => {
            scanTimersRef.current.delete(fileId);
            scanFileAndEnqueue(fileId, content);
          },
          immediate ? 0 : 240,
        ),
      );
    },
    [scanFileAndEnqueue],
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
    [saveActiveEditorState],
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
    [switchFile],
  );

  const openReference = useCallback(
    (ref) => {
      if (!filesRef.current.has(ref.url)) {
        const owner = filesRef.current.get(activeIdRef.current);
        if (!owner || filesRef.current.size >= LIMITS.files) {
          showToast("Limite de arquivos atingido.");
          return;
        }
        const remote = {
          id: ref.url,
          url: ref.url,
          name: filenameFromUrl(ref.url),
          source: "remote",
          kind: ref.kind,
          lang: langFromName(ref.url, ref.kind === "css" ? "css" : "javascript"),
          content: "",
          refs: [],
          status: "queued",
          depth: owner.depth + 1,
          dirty: false,
          selection: 0,
          scrollTop: 0,
          error: "",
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
    [runFetchQueue, showToast, switchFile],
  );

  const loadDomTree = useCallback((htmlCode) => {
    const parsed = new DOMParser().parseFromString(htmlCode, "text/html");
    setDomDoc(parsed);
    const rootEl = parsed.documentElement;
    if (rootEl) {
      setDomExpandedNodes(new Set([rootEl]));
      setDomSelectedNode(rootEl);
    } else {
      setDomExpandedNodes(new Set());
      setDomSelectedNode(null);
    }
    setDomNodeCount(`${parsed.querySelectorAll("*").length.toLocaleString("pt-BR")} nós`);
  }, []);

  const resetProject = useCallback(
    (
      code: string,
      options: {
        base?: string;
        name?: string;
        lang?: string;
        inspectorSnapshot?: boolean;
        skipDomTree?: boolean;
      } = {},
    ) => {
      projectVersionRef.current += 1;
      cancelAllFetches();
      const newExplicitBase = options.base || "";
      setExplicitBase(newExplicitBase);
      if (newExplicitBase) setBaseUrlInput(newExplicitBase);

      const detected = detectLanguage(code);
      const name =
        options.name || (detected === "html" ? "index.html" : `codigo.${EXT_FOR[detected] || "txt"}`);
      const lang =
        options.lang && options.lang !== "auto"
          ? options.lang
          : options.name
            ? langFromName(name, detected)
            : detected;

      const rootFile = {
        id: ROOT_ID,
        name,
        kind: "root",
        url: "",
        source: "local",
        lang,
        content: code,
        refs: [],
        status: "loaded",
        depth: 0,
        dirty: false,
        selection: 0,
        scrollTop: 0,
        error: "",
        generation: projectVersionRef.current,
      };
      rootFile.refs = options.inspectorSnapshot
        ? []
        : referencesFor(rootFile, newExplicitBase, defaultBaseUrl);

      const initialMap = new Map([[ROOT_ID, rootFile]]);
      for (const ref of rootFile.refs) {
        if (initialMap.size >= LIMITS.files) break;
        if (initialMap.has(ref.url)) continue;
        const remote = {
          id: ref.url,
          url: ref.url,
          name: filenameFromUrl(ref.url),
          source: "remote",
          kind: ref.kind,
          lang: langFromName(ref.url, ref.kind === "css" ? "css" : "javascript"),
          content: "",
          refs: [],
          status: "queued",
          depth: 1,
          dirty: false,
          selection: 0,
          scrollTop: 0,
          error: "",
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
          annotations: [remoteSourceUpdate.of(true), Transaction.addToHistory.of(false)],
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

      if (!options.skipDomTree) loadDomTree(code);
      if (!options.inspectorSnapshot) window.setTimeout(runFetchQueue, 0);
    },
    [cancelAllFetches, defaultBaseUrl, loadDomTree, runFetchQueue],
  );

  // ==========================================================================
  // CODEMIRROR INITIALIZATION
  // ==========================================================================

  useEffect(() => {
    if (inspectorTab !== "source" || !editorContainerRef.current) return;

    const resourcePlugin = ViewPlugin.fromClass(
      class {
        decorations: ReturnType<typeof Decoration.set>;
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
                class: "cm-resource-link",
                attributes: { "data-resource-url": ref.url, title: `Abrir ${ref.raw} no explorador` },
              }).range(ref.from, ref.to),
            );
          }
          return marks.length ? Decoration.set(marks, true) : Decoration.none;
        }
      },
      { decorations: (plugin) => plugin.decorations },
    );

    const searchPlugin = ViewPlugin.fromClass(
      class {
        decorations: ReturnType<typeof Decoration.set>;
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
                  class: i === index ? "cm-search-current" : "cm-search-match",
                }).range(match.from, match.to),
              );
            }
          }
          return marks.length ? Decoration.set(marks, true) : Decoration.none;
        }
      },
      { decorations: (plugin) => plugin.decorations },
    );

    try {
      const startState = EditorState.create({
        doc: filesRef.current.get(activeIdRef.current)?.content || "",
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          drawSelection(),
          highlightActiveLine(),
          history(),
          foldGutter({
            markerDOM(open) {
              const mark = document.createElement("span");
              mark.textContent = open ? "⌄" : "›";
              mark.setAttribute("aria-label", open ? "Recolher" : "Expandir");
              return mark;
            },
          }),
          bracketMatching(),
          indentOnInput(),
          customHighlightStyle,
          closeBrackets(),
          autocompletion(),
          highlightSelectionMatches(),
          compartmentsRef.current.language.of(
            getLanguageExtension(filesRef.current.get(activeIdRef.current)?.lang || "html"),
          ),
          compartmentsRef.current.wrap.of(wordWrap ? EditorView.lineWrapping : []),
          resourcePlugin,
          searchPlugin,
          EditorView.domEventHandlers({
            click(event) {
              const el = event.target instanceof Element ? event.target.closest(".cm-resource-link") : null;
              const url = el?.getAttribute("data-resource-url");
              if (!url) return false;
              const owner = filesRef.current.get(activeIdRef.current);
              const currentDoc = cmViewRef.current?.state.doc.toString() || "";
              const ref =
                owner?.refs.find((entry) => entry.url === url) ||
                referencesFor(
                  { ...owner, content: currentDoc },
                  explicitBaseRef.current,
                  defaultBaseUrl,
                ).find((entry) => entry.url === url);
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
            if (update.docChanged && !update.transactions.some((tr) => tr.annotation(remoteSourceUpdate))) {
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
              "&": { backgroundColor: "var(--bg)", color: "var(--text)" },
              ".cm-content": { minHeight: "100%" },
              ".cm-cursor": { borderLeftColor: "var(--accent)" },
              ".cm-focused": { outline: "none" },
            },
            { dark: true },
          ),
        ],
      });

      const view = new EditorView({
        state: startState,
        parent: editorContainerRef.current,
      });
      cmViewRef.current = view;
      setEditorMode("cm6");

      return () => {
        view.destroy();
        cmViewRef.current = null;
      };
    } catch (error) {
      console.error("CodeMirror error:", error);
      setEditorMode("fallback");
      showToast("CodeMirror não carregou. Modo texto ativo.");
    }
  }, [defaultBaseUrl, openReference, scheduleScan, showToast, inspectorTab]);

  // ==========================================================================
  // INITIAL BOOTSTRAP & URL HASH / POSTMESSAGE LISTENERS
  // ==========================================================================

  const openHtmlUrl = useCallback(
    async (inputUrl) => {
      const url = safeHttpUrl(inputUrl, defaultBaseUrl);
      if (!url) {
        showToast("Informe uma URL HTTP(S) válida.");
        return;
      }
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), LIMITS.timeout);
      try {
        const response = await fetch(url, { credentials: "omit", mode: "cors", signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const text = await response.text();
        resetProject(text, { name: filenameFromUrl(url) || "index.html", lang: "html", base: url });
        setSidebarOpen(false);
      } catch (error) {
        showToast(`Erro ao abrir URL (CORS): ${error?.message || error}`);
      } finally {
        window.clearTimeout(timeout);
      }
    },
    [defaultBaseUrl, resetProject, showToast],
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
      if (hashPayload.inspector) {
        window.history.replaceState(window.history.state, "", "#dom-inspector");
        lastReceivedHashRef.current = window.location.hash;
      }
    } else if (hashPayload?.url) {
      resetProject(defaultHtml, { lang: "html", name: "index.html" });
      lastReceivedHashRef.current = window.location.hash;
      void openHtmlUrl(hashPayload.url);
    } else {
      resetProject(defaultHtml, { lang: "html", name: "index.html" });
    }

    const handleHashChange = () => {
      if (!window.location.hash || window.location.hash === lastReceivedHashRef.current) return;
      try {
        const payload = parseHash();
        if (!payload) return;
        lastReceivedHashRef.current = window.location.hash;
        if (payload.code !== null) {
          if (!payload.inspector || !filesRef.current.get(ROOT_ID)?.dirty) {
            resetProject(payload.code, payload);
          }
          if (payload.inspector) {
            window.history.replaceState(window.history.state, "", "#dom-inspector");
            lastReceivedHashRef.current = window.location.hash;
          }
          showToast("Código recebido.");
        } else if (payload.url) {
          void openHtmlUrl(payload.url);
        }
      } catch (error) {
        showToast(`Base64 inválido: ${error.message}`);
      }
    };

    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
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
      if (openerOriginRef.current && event.origin !== openerOriginRef.current) return;
      const payload = readPayload(event.data);
      if (!payload) return;

      if (payload.kind === "snapshot" || payload.session === inspectorSessionRef.current) {
        lastContact.current = Date.now();
        setConnection("connected");
      }
      if (payload.kind === "metrics" && payload.session === inspectorSessionRef.current) {
        setTransportMetrics(payload.metrics);
        return;
      }
      if (payload.kind === "selection" && payload.session === inspectorSessionRef.current) {
        setInspectorTab("dom");
        setRemoteSelection({ selector: payload.selector, tag: payload.tag, attributes: payload.attributes });
        const domDoc = domDocRef.current;
        if (domDoc?.documentElement) {
          let target = null;
          try {
            if (payload.selector) target = domDoc.querySelector(payload.selector);
          } catch {}
          const resolved =
            target || (Array.isArray(payload.path) ? domByPath(payload.path, domDoc.documentElement) : null);
          if (resolved) {
            const chain = new Set<Node>();
            let curr: Node | null = resolved as Node;
            while (curr && curr !== domDoc.documentElement) {
              chain.add(curr);
              curr = curr.parentNode;
            }
            chain.add(domDoc.documentElement);
            setDomExpandedNodes(chain);
            setDomSelectedNode(resolved as Node);
          }
        }
        return;
      }

      if (payload.kind === "snapshot") {
        if (inspectorSessionRef.current && payload.session !== inspectorSessionRef.current) return;
        openerOriginRef.current = event.origin;
        inspectorSessionRef.current = payload.session || "";
        if (payload.html) {
          resetProject(payload.html, {
            lang: "html",
            name: "index.html",
            base: payload.url || "",
            inspectorSnapshot: true,
            skipDomTree: Boolean(payload.structure),
          });
        }
        if (payload.structure) {
          const structure = structureDocument(payload.structure);
          remoteDocRef.current = structure;
          setDomDoc(structure);
          setDomExpandedNodes(new Set([structure.documentElement]));
          setInspectorTab("dom");
        }
        setDiagnosticsData({
          url: payload.url,
          title: payload.title,
          time: payload.time,
          userAgent: payload.userAgent,
          htmlLength: (payload.html || "").length,
          domExported: Boolean(payload.html || payload.structure),
        });
        setNetworkEvents((payload.network || []).slice(-600));
        setConsoleEvents((payload.console || []).slice(-600));
        setRuntimeEvents((Array.isArray(payload.events) ? payload.events : []).slice(-600));
      } else if (payload.kind === "structure" && payload.session === inspectorSessionRef.current) {
        const next = remoteDocRef.current
          ? reconcileStructure(remoteDocRef.current, payload.structure)
          : structureDocument(payload.structure);
        remoteDocRef.current = next;
        setDomDoc(next);
        setDomRevision((value) => value + 1);
        if (typeof payload.html === "string") {
          const html = payload.html;
          const root = filesRef.current.get(ROOT_ID);
          if (root && !root.dirty && root.content !== html) {
            const view = cmViewRef.current;
            if (activeIdRef.current === ROOT_ID && view) {
              view.dispatch({
                changes: { from: 0, to: view.state.doc.length, insert: html },
                annotations: [remoteSourceUpdate.of(true), Transaction.addToHistory.of(false)],
              });
            } else if (activeIdRef.current === ROOT_ID && fallbackTextareaRef.current) {
              fallbackTextareaRef.current.value = html;
            }
            setFilesMap((previous) => {
              const current = previous.get(ROOT_ID);
              if (!current || current.dirty) return previous;
              const nextFiles = new Map(previous);
              nextFiles.set(ROOT_ID, { ...current, content: html });
              return nextFiles;
            });
          }
        }
        setDomExpandedNodes(
          (previous) => new Set([...previous].filter((node) => next.contains(node as Node))),
        );
        setDomSelectedNode((previous) => (previous && next.contains(previous) ? previous : null));
      } else if (
        (payload.kind === "event" || payload.kind === "batch") &&
        payload.session === inspectorSessionRef.current
      ) {
        const entries = payload.kind === "batch" ? payload.data : [payload.data];
        if (payload.channel === "network") {
          setNetworkEvents((prev) => [...prev, ...entries].slice(-600));
        } else if (payload.channel === "events") {
          if (!eventsPausedRef.current) setRuntimeEvents((prev) => [...prev, ...entries].slice(-600));
        } else if (payload.channel === "console") {
          setConsoleEvents((prev) => [...prev, ...entries].slice(-600));
        }
      }
    };

    window.addEventListener("message", handleMessage);
    if (window.opener) {
      window.opener.postMessage({ rodInspector: 1, kind: "ready" }, "*");
    }
    const heartbeat = window.setInterval(() => {
      if (!window.opener || window.opener.closed) {
        setConnection("disconnected");
        return;
      }
      if (Date.now() - lastContact.current > 5000) {
        setConnection("reconnecting");
        window.opener.postMessage({ rodInspector: 1, kind: "ready" }, openerOriginRef.current || "*");
      }
    }, 3000);
    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener("message", handleMessage);
    };
  }, [resetProject]);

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
            EditorView.scrollIntoView(from, { y: "center", x: "center", yMargin: 65, xMargin: 30 }),
            searchRefreshEffect.of(null),
          ],
        });
      } else if (fallbackTextareaRef.current) {
        const fb = fallbackTextareaRef.current;
        fb.setSelectionRange(from, to);
        const before = fb.value.slice(0, from);
        const line = before.split("\n").length - 1;
        fb.scrollTop = Math.max(0, line * parseFloat(getComputedStyle(fb).lineHeight) - fb.clientHeight / 2);
      }
    },
    [searchMatches],
  );

  useEffect(() => {
    if (!searchOpen) {
      setSearchMatches([]);
      setSearchIndex(-1);
      setSearchError("");
      searchStateRef.current = { matches: [], index: -1 };
      cmViewRef.current?.dispatch({ effects: searchRefreshEffect.of(null) });
      return;
    }

    const timer = window.setTimeout(() => {
      if (!searchQuery) {
        setSearchMatches([]);
        setSearchIndex(-1);
        setSearchError("");
        searchStateRef.current = { matches: [], index: -1 };
        cmViewRef.current?.dispatch({ effects: searchRefreshEffect.of(null) });
        return;
      }

      const code = cmViewRef.current ? cmViewRef.current.state.doc.toString() : activeFile.content;
      const found = [];
      try {
        const flags = searchCaseSensitive ? "g" : "gi";
        const pattern = searchRegex ? searchQuery : searchQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const regex = new RegExp(pattern, flags);
        let match;
        while ((match = regex.exec(code)) && found.length < 20000) {
          if (match[0].length === 0) {
            regex.lastIndex++;
            continue;
          }
          found.push({ from: match.index, to: match.index + match[0].length });
        }
        setSearchError("");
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
        setSearchError("Regex inválida");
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
      javascript: { parser: "babel", plugins: ["babel", "estree", "html", "postcss"] },
      typescript: { parser: "typescript", plugins: ["typescript", "estree", "html", "postcss"] },
      html: { parser: "html", plugins: ["html", "babel", "estree", "typescript", "postcss"] },
      css: { parser: "css", plugins: ["postcss"] },
      json: { parser: "json", plugins: ["babel", "estree"] },
      markdown: { parser: "markdown", plugins: ["markdown"] },
    }[lang];

    if (!cfg) {
      showToast("Selecione uma linguagem compatível com Prettier.");
      return;
    }

    setIsFormatting(true);
    try {
      await loadScript(`${PRETTIER_BASE}/standalone.js`);
      await Promise.all(cfg.plugins.map((name) => loadScript(`${PRETTIER_BASE}/plugins/${name}.js`)));
      const formatterWindow = window as Window & {
        prettier?: { format: (source: string, options: Record<string, unknown>) => Promise<string> };
        prettierPlugins?: unknown;
      };
      if (!formatterWindow.prettier?.format || !formatterWindow.prettierPlugins) {
        throw new Error("Prettier indisponível");
      }

      const code = cmViewRef.current ? cmViewRef.current.state.doc.toString() : activeFile.content;
      const formatted = await formatterWindow.prettier.format(code, {
        parser: cfg.parser,
        plugins: formatterWindow.prettierPlugins,
        tabWidth: 2,
        singleQuote: true,
        semi: true,
        printWidth: 100,
        endOfLine: "lf",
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
        showToast("Arquivo formatado com Prettier ✨");
      } else {
        showToast("O arquivo já está formatado.");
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
    const temp = document.createElement("textarea");
    temp.value = text;
    temp.style.position = "fixed";
    temp.style.left = "-200vw";
    document.body.appendChild(temp);
    temp.select();
    const ok = document.execCommand("copy");
    temp.remove();
    if (!ok) throw new Error("Cópia bloqueada");
  };

  const handleCopyCode = async () => {
    try {
      const code = cmViewRef.current ? cmViewRef.current.state.doc.toString() : activeFile.content;
      await copyToClipboard(code);
      showToast("Código copiado.");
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
      const url = `${window.location.href.split("#")[0]}#${hash}`;
      await copyToClipboard(url);
      showToast("Link Base64 copiado.");
    } catch (error) {
      showToast(error.message);
    }
  };

  const handleSaveFile = useCallback(() => {
    const file = filesRef.current.get(activeIdRef.current);
    if (!file) return;
    const code = cmViewRef.current ? cmViewRef.current.state.doc.toString() : file.content;
    const blob = new Blob([code], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const extension = EXT_FOR[resolveLanguage(file, file.lang)] || "txt";
    const name = file.name || `codigo.${extension}`;
    link.download = /\.[a-z0-9]+$/i.test(name) ? name : `${name}.${extension}`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 3500);
  }, []);

  const handleExportBundle = () => {
    try {
      const now = new Date().toISOString();
      const sections = ["INSPEKTOR DIAGNOSTIC BUNDLE v1", now];
      const append = (name: string, value: unknown) => {
        const body = typeof value === "string" ? value : JSON.stringify(value, null, 2);
        sections.push(`========== BEGIN ${name} ==========\n${body ?? "Unavailable"}\n========== END ${name} ==========`);
      };
      append("SESSION", { diagnosticsData, connection, eventsPaused, lastContact: lastContact.current, retentionPerChannel: 600, note: "Retained captures only. May contain private page data." });
      append("TRANSPORT METRICS", transportMetrics);
      append("DOM SNAPSHOT", domDoc ? new XMLSerializer().serializeToString(domDoc) : "Unavailable");
      append("NETWORK", networkEvents);
      append("CONSOLE", consoleEvents);
      append("RUNTIME EVENTS", runtimeEvents);
      append("REMOTE SELECTION", remoteSelection);
      for (const [id, file] of filesRef.current) {
        const { content, ...metadata } = file;
        append("FILE METADATA", metadata);
        append(id === ROOT_ID ? "HTML SOURCE" : "ASSET SOURCE", id === activeIdRef.current && inspectorTab === "source" ? cmViewRef.current?.state.doc.toString() ?? fallbackTextareaRef.current?.value ?? content : content);
      }
      const url = URL.createObjectURL(new Blob([sections.join("\n\n"), "\n"], { type: "text/plain;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `inspektor-${now.replace(/[:.]/g, "-")}.txt`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      showToast("Bundle TXT exportado.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error));
    }
  };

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
      e.target.value = "";
    }
  };

  const handleSetBaseUrl = () => {
    const url = safeHttpUrl(baseUrlInput.trim(), defaultBaseUrl);
    if (!url) {
      showToast("URL base inválida.");
      return;
    }
    const root = filesRef.current.get(ROOT_ID);
    resetProject(root?.content || "", {
      name: root?.name || "index.html",
      lang: root?.lang || "auto",
      base: url,
    });
    showToast("URL base atualizada.");
  };

  const handleReloadAssets = () => {
    let count = 0;
    setFilesMap((prev) => {
      const next = new Map(prev);
      for (const [id, file] of next.entries()) {
        if (id === ROOT_ID || file.dirty) continue;
        next.set(id, { ...file, status: "queued", error: "" });
        fetchQueueRef.current.push({ id, version: projectVersionRef.current });
        count++;
      }
      return next;
    });
    if (!count) {
      showToast("Não há arquivos remotos para recarregar.");
      return;
    }
    window.setTimeout(runFetchQueue, 0);
    showToast(`Recarregando ${count} arquivos…`);
  };

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        handleSaveFile();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => {
          searchInputRef.current?.focus({ preventScroll: true });
          searchInputRef.current?.select();
        }, 10);
      }
      if (event.key === "Escape") {
        setSidebarOpen(false);
        if (searchOpen) {
          setSearchOpen(false);
          setSearchResultsOpen(false);
          cmViewRef.current?.focus();
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [handleSaveFile, searchOpen]);

  // ==========================================================================
  // COMPUTED DATA FOR RENDERING
  // ==========================================================================

  const groupedTree = useMemo(() => {
    const filter = fileFilter.trim().toLowerCase();
    const groups = [
      { kind: "html", name: "HTML / PRINCIPAL", files: [] },
      { kind: "js", name: "JAVASCRIPT", files: [] },
      { kind: "css", name: "CSS", files: [] },
    ];
    for (const file of filesMap.values()) {
      if (!`${file.name} ${file.url}`.toLowerCase().includes(filter)) continue;
      if (file.id === ROOT_ID) groups[0].files.push(file);
      else groups[file.kind === "css" ? 2 : 1].files.push(file);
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
      return Array.from(domDoc.querySelectorAll("*"))
        .filter((n) => n.localName.includes(needle) || n.id.toLowerCase().includes(needle))
        .slice(0, 300);
    }
  }, [domQuery, domDoc, domRevision]);

  const lineCount = useMemo(() => activeFile.content.split("\n").length, [activeFile.content]);

  // ==========================================================================
  // RENDER
  // ==========================================================================

  return (
    <div className={`rod-workspace ${sidebarOpen ? "sidebar-open" : ""}`}>
      <style>{workspaceCss}</style>
      {/* HEADER / TOPBAR */}
      <header className="topbar">
        <div className="titlebar">
          {onBack && (
            <WorkspaceButton
              type="button"
              className="icon-button"
              aria-label="Voltar ao Studio"
              title="Studio"
              onClick={onBack}
            >
              <ArrowLeft size={16} />
            </WorkspaceButton>
          )}
          <WorkspaceButton
            id="explorer-toggle"
            type="button"
            className="icon-button"
            aria-label="Abrir arquivos"
            aria-pressed={sidebarOpen}
            onClick={() => setSidebarOpen((prev) => !prev)}
          >
            <PanelLeft size={16} />
          </WorkspaceButton>
          <div className="brand">
            <span className="brand-mark">
              <Code2 size={17} />
            </span>
            <span className="brand-name">Inspektor</span>
            <span id="crumb">
              {activeFile.url || (explicitBase ? shortOrigin(explicitBase) : "Mini Workspace")}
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

        <nav className="toolbar" aria-label="Ações" hidden={inspectorTab !== "source"}>
          <WorkspaceButton
            type="button"
            onClick={() => {
              setSearchOpen(true);
              window.setTimeout(() => {
                searchInputRef.current?.focus({ preventScroll: true });
                searchInputRef.current?.select();
              }, 10);
            }}
          >
            <Search size={15} /> <span>Buscar</span>
          </WorkspaceButton>
          <WorkspaceButton
            type="button"
            className="primary"
            disabled={isFormatting}
            onClick={handleFormatCode}
          >
            <Wand2 size={15} /> <span>{isFormatting ? "Formatando…" : "Formatar"}</span>
          </WorkspaceButton>
          <WorkspaceButton
            type="button"
            data-active={String(wordWrap)}
            aria-pressed={wordWrap}
            onClick={handleToggleWrap}
          >
            <WrapText size={15} /> <span>Wrap</span>
          </WorkspaceButton>
          <WorkspaceButton type="button" onClick={() => cmViewRef.current && foldAll(cmViewRef.current)}>
            <ChevronsDownUp size={15} /> <span>Recolher</span>
          </WorkspaceButton>
          <WorkspaceButton type="button" onClick={() => cmViewRef.current && unfoldAll(cmViewRef.current)}>
            <ChevronsUpDown size={15} /> <span>Expandir</span>
          </WorkspaceButton>
          <WorkspaceButton type="button" onClick={handleCopyCode}>
            <Copy size={15} /> <span>Copiar</span>
          </WorkspaceButton>
          <WorkspaceButton type="button" onClick={handleCopyLink}>
            <Link2 size={15} /> <span>Link</span>
          </WorkspaceButton>
          <WorkspaceButton type="button" onClick={() => fileInputRef.current?.click()}>
            <FolderOpen size={15} /> <span>Abrir</span>
          </WorkspaceButton>
          <WorkspaceButton type="button" onClick={handleExportBundle} title="Exportar capturas e arquivos em TXT" aria-label="Exportar bundle TXT">
            <Download size={15} /> <span>Bundle TXT</span>
          </WorkspaceButton>
          <WorkspaceButton type="button" onClick={handleSaveFile}>
            <Download size={15} /> <span>Salvar</span>
          </WorkspaceButton>
        </nav>
      </header>

      {/* MAIN WORKSPACE */}
      <main className="main">
        {/* SIDEBAR EXPLORER */}
        <Drawer.Root
          direction="left"
          open={sidebarOpen}
          onOpenChange={setSidebarOpen}
          shouldScaleBackground={false}
        >
          <Drawer.Portal>
            <Drawer.Overlay className="inspektor-drawer-overlay" />
            <Drawer.Content className="rod-workspace inspektor-drawer">
              <Drawer.Title className="inspektor-sr-only">Explorador de arquivos</Drawer.Title>
              <Drawer.Description className="inspektor-sr-only">Arquivos do projeto atual</Drawer.Description>
              <aside className="sidebar" aria-label="Explorador de arquivos">
                <div className="sidebar-heading">
                  <span>
                    Explorador <span>({filesMap.size})</span>
                  </span>
                  <WorkspaceButton
                    type="button"
                    title="Fechar explorador"
                    onClick={() => setSidebarOpen(false)}
                  >
                    ✕
                  </WorkspaceButton>
                </div>
                <Input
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
                        ? "Nenhum arquivo encontrado."
                        : "Adicione <script src> ou <link rel=stylesheet> ao HTML para descobrir arquivos."}
                    </p>
                  ) : (
                    groupedTree.map((group) => (
                      <React.Fragment key={group.kind}>
                        <div className="section-title">
                          {group.name}
                          <small> {group.files.length}</small>
                        </div>
                        {group.files.map((file) => (
                          <WorkspaceButton
                            key={file.id}
                            type="button"
                            className="file-row"
                            data-kind={file.id === ROOT_ID ? "html" : file.kind}
                            data-active={String(file.id === activeId)}
                            title={file.url || "Arquivo principal"}
                            aria-label={`${file.name} ${file.status}`}
                            onClick={() => {
                              switchFile(file.id);
                              if (file.status === "error") {
                                showToast(`Falha ao carregar: ${file.error}`);
                              }
                              setSidebarOpen(false);
                            }}
                          >
                            <span className="file-icon">
                              {file.id === ROOT_ID ? "<>" : file.kind === "css" ? "#" : "JS"}
                            </span>
                            <span className="file-info">
                              <span className="file-name">
                                {file.name}
                                {file.dirty ? " •" : ""}
                              </span>
                              <span className="file-path">
                                {file.id === ROOT_ID ? "Local · Shortcuts / Base64" : shortOrigin(file.url)}
                              </span>
                            </span>
                            <span
                              className="file-state"
                              data-status={file.status}
                              title={file.status === "error" ? file.error : undefined}
                            >
                              {file.status === "loading"
                                ? "◌"
                                : file.status === "error"
                                  ? "!"
                                  : file.status === "loaded"
                                    ? "✓"
                                    : "·"}
                            </span>
                          </WorkspaceButton>
                        ))}
                      </React.Fragment>
                    ))
                  )}
                </div>

                <div className="sidebar-bottom">
                  <label htmlFor="base-url">URL base para caminhos relativos</label>
                  <div className="base-input-row">
                    <Input
                      id="base-url"
                      type="url"
                      spellCheck={false}
                      placeholder="https://site.com/pagina.html"
                      value={baseUrlInput}
                      onChange={(e) => setBaseUrlInput(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleSetBaseUrl()}
                    />
                    <WorkspaceButton type="button" onClick={handleSetBaseUrl}>
                      OK
                    </WorkspaceButton>
                  </div>
                  <div className="base-note">
                    Use a URL original do HTML. Recursos externos precisam permitir CORS para leitura no
                    editor.
                  </div>
                  <label htmlFor="url-input">Abrir HTML por URL (CORS)</label>
                  <div className="open-url-row">
                    <Input
                      id="url-input"
                      type="url"
                      spellCheck={false}
                      placeholder="https://site.com/index.html"
                      value={openUrlInput}
                      onChange={(e) => setOpenUrlInput(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && openHtmlUrl(openUrlInput)}
                    />
                    <WorkspaceButton type="button" onClick={() => openHtmlUrl(openUrlInput)}>
                      Abrir
                    </WorkspaceButton>
                  </div>
                  <WorkspaceButton
                    type="button"
                    style={{ width: "100%", minHeight: "32px" }}
                    onClick={handleReloadAssets}
                  >
                    ↻ Recarregar JS/CSS
                  </WorkspaceButton>
                </div>
              </aside>
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>

        {/* WORKBENCH */}
        <section className="workbench" aria-label="Mini editor VS Code">
          {/* INSPECTOR NAVIGATION */}
          <nav className="inspector-nav" aria-label="Painéis de diagnóstico">
            <WorkspaceButton
              type="button"
              aria-pressed={inspectorTab === "dom"}
              onClick={() => setInspectorTab("dom")}
            >
              <GitBranch size={17} />
              <span>DOM</span>
            </WorkspaceButton>
            <WorkspaceButton
              type="button"
              aria-pressed={inspectorTab === "source"}
              onClick={() => {
                setInspectorTab("source");
                window.setTimeout(() => cmViewRef.current?.requestMeasure(), 0);
              }}
            >
              <Code2 size={17} />
              <span>Source</span>
            </WorkspaceButton>
            <WorkspaceButton
              type="button"
              aria-pressed={inspectorTab === "network"}
              onClick={() => setInspectorTab("network")}
            >
              <Network size={17} />
              <span>Network</span>
              <small>{networkEvents.length || ""}</small>
            </WorkspaceButton>
            <WorkspaceButton
              type="button"
              aria-pressed={inspectorTab === "console"}
              onClick={() => setInspectorTab("console")}
            >
              <Terminal size={17} />
              <span>Console</span>
              <small>{consoleEvents.length || ""}</small>
            </WorkspaceButton>
            <WorkspaceButton
              aria-pressed={inspectorTab === "events"}
              onClick={() => setInspectorTab("events")}
            >
              <Activity size={17} />
              <span>Events</span>
              <small>{runtimeEvents.length || ""}</small>
            </WorkspaceButton>
            <WorkspaceButton
              type="button"
              aria-pressed={inspectorTab === "diagnostics"}
              onClick={() => setInspectorTab("diagnostics")}
            >
              <Settings size={17} />
              <span>Info</span>
            </WorkspaceButton>
          </nav>

          {/* INSPECTOR PANELS (DOM / NETWORK / CONSOLE / DIAGNOSTICS) */}
          {inspectorTab !== "source" && (
            <div id="inspector-output">
              {inspectorTab === "dom" && (
                <section id="inspector-dom">
                  <div className="dom-tools">
                    <Input
                      type="search"
                      placeholder="Buscar CSS selector ou texto…"
                      autoComplete="off"
                      value={domQuery}
                      onChange={(e) => setDomQuery(e.target.value)}
                    />
                    <WorkspaceButton
                      type="button"
                      onClick={() => {
                        if (!window.opener) {
                          showToast("Abra pelo dock da página original.");
                          return;
                        }
                        if (openerOriginRef.current)
                          window.opener.postMessage(
                            { rodInspector: 1, kind: "pick" },
                            openerOriginRef.current,
                          );
                      }}
                    >
                      ⌖ Pick
                    </WorkspaceButton>
                    <WorkspaceButton
                      type="button"
                      onClick={() => {
                        const code = cmViewRef.current
                          ? cmViewRef.current.state.doc.toString()
                          : activeFile.content;
                        loadDomTree(code);
                      }}
                    >
                      ↻
                    </WorkspaceButton>
                    <span id="dom-count">
                      {domSearchMatches ? `${domSearchMatches.length} resultados` : domNodeCount}
                    </span>
                  </div>

                  <VirtualDomTree
                    roots={domSearchMatches ?? (domDoc?.documentElement ? [domDoc.documentElement] : [])}
                    expanded={domExpandedNodes}
                    selected={domSelectedNode}
                    revision={domRevision}
                    onSelect={setDomSelectedNode}
                    onToggle={(targetNode) =>
                      setDomExpandedNodes((prev) => {
                        const next = new Set(prev);
                        if (next.has(targetNode)) next.delete(targetNode);
                        else next.add(targetNode);
                        return next;
                      })
                    }
                  />

                  {remoteSelection && (
                    <div className="dom-tools">
                      <code>{remoteSelection.selector}</code>
                      <WorkspaceButton
                        onClick={() =>
                          window.opener?.postMessage(
                            { rodInspector: 1, kind: "highlight", selector: remoteSelection.selector },
                            openerOriginRef.current,
                          )
                        }
                      >
                        Localizar na página
                      </WorkspaceButton>
                      <ObjectInspector data={remoteSelection} options={{ expandDepth: 1 }} />
                    </div>
                  )}
                  {domSelectedNode && (
                    <Drawer.Root direction="bottom" shouldScaleBackground={false} snapPoints={[0.35, 0.7, 1]}>
                      <Drawer.Trigger asChild>
                        <button type="button" className="dom-properties-trigger">
                          Propriedades · {domCssPath(domSelectedNode) || domSelectedNode.nodeName}
                        </button>
                      </Drawer.Trigger>
                      <Drawer.Portal>
                        <Drawer.Overlay className="inspektor-drawer-overlay" />
                        <Drawer.Content className="rod-workspace inspektor-properties">
                          <Drawer.Title className="inspektor-sr-only">Propriedades DOM</Drawer.Title>
                          <Drawer.Description className="inspektor-sr-only">
                            Atributos do nó selecionado
                          </Drawer.Description>
                          <div className="inspektor-handle" />
                          <div id="dom-details">
                            <header className="activity-heading">
                              <strong>Propriedades</strong>
                              <Drawer.Close asChild>
                                <button type="button" aria-label="Fechar propriedades">
                                  ✕
                                </button>
                              </Drawer.Close>
                            </header>
                            <code>{domCssPath(domSelectedNode) || domSelectedNode.nodeName}</code>
                            {domSelectedNode.nodeType === 1 && (
                              <>
                                <dl className="dom-attributes">
                                  {Array.from((domSelectedNode as Element).attributes).map((a) => (
                                    <div key={a.name}>
                                      <dt>{a.name}</dt>
                                      <dd>{a.value}</dd>
                                    </div>
                                  ))}
                                </dl>
                                <WorkspaceButton
                                  type="button"
                                  onClick={() => {
                                    setInspectorTab("source");
                                    const raw = cmViewRef.current
                                      ? cmViewRef.current.state.doc.toString()
                                      : activeFile.content;
                                    const serialized = (domSelectedNode as Element).outerHTML;
                                    const marker = `<${(domSelectedNode as Element).localName}`;
                                    let at =
                                      serialized && serialized.length < 100000 ? raw.indexOf(serialized) : -1;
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
                                </WorkspaceButton>
                              </>
                            )}
                          </div>
                        </Drawer.Content>
                      </Drawer.Portal>
                    </Drawer.Root>
                  )}
                </section>
              )}

              <ActivityPanels
                {...{
                  inspectorTab,
                  networkEvents,
                  consoleEvents,
                  diagnosticsData,
                  transportMetrics,
                  connection,
                  runtimeEvents,
                  eventsPaused,
                  onToggleEvents: toggleEvents,
                  onClearEvents: () => setRuntimeEvents([]),
                }}
              />
            </div>
          )}

          {/* SOURCE CODE VIEW */}
          {inspectorTab === "source" && (
            <>
              {/* FILE TABS */}
              <div className="tabs" role="tablist" aria-label="Arquivos abertos">
                {openTabs.map((id) => {
                  const file = filesMap.get(id);
                  if (!file) return null;
                  const isActive = id === activeId;
                  return (
                    <WorkspaceButton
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
                              ? "var(--green)"
                              : file.kind === "css"
                                ? "var(--accent)"
                                : "var(--yellow)",
                        }}
                      >
                        {file.id === ROOT_ID ? "◇" : file.kind === "css" ? "#" : "JS"}
                      </span>
                      <span className="tab-name">
                        {file.name}
                        {file.dirty ? " •" : ""}
                      </span>
                      {id !== ROOT_ID && (
                        <span className="tab-close" title="Fechar aba" onClick={(e) => closeTab(id, e)}>
                          ×
                        </span>
                      )}
                    </WorkspaceButton>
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
                    <WorkspaceButton
                      key={`${ref.from}:${ref.url}`}
                      type="button"
                      title={ref.url}
                      onClick={() => openReference(ref)}
                    >
                      ↗ {ref.raw}
                    </WorkspaceButton>
                  ))
                )}
              </div>

              {/* SEARCH PANEL */}
              {searchOpen && (
                <div className="search-panel" role="search" aria-label="Buscar no código">
                  <Input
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
                      if (e.key === "Enter") {
                        e.preventDefault();
                        goToSearchResult(searchIndex + (e.shiftKey ? -1 : 1));
                      }
                      if (e.key === "Escape") {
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
                        searchMatches.length >= 20000 ? "+" : ""
                      }`}
                  </span>
                  <WorkspaceButton
                    className="search-action"
                    type="button"
                    title="Anterior"
                    aria-label="Resultado anterior"
                    disabled={!searchMatches.length}
                    onClick={() => goToSearchResult(searchIndex - 1)}
                  >
                    ↑
                  </WorkspaceButton>
                  <WorkspaceButton
                    className="search-action"
                    type="button"
                    title="Próximo"
                    aria-label="Próximo resultado"
                    disabled={!searchMatches.length}
                    onClick={() => goToSearchResult(searchIndex + 1)}
                  >
                    ↓
                  </WorkspaceButton>
                  <WorkspaceButton
                    className="search-action"
                    type="button"
                    aria-pressed={searchCaseSensitive}
                    title="Diferenciar maiúsculas"
                    onClick={() => setSearchCaseSensitive((v) => !v)}
                  >
                    Aa
                  </WorkspaceButton>
                  <WorkspaceButton
                    className="search-action"
                    type="button"
                    aria-pressed={searchRegex}
                    title="Expressão regular"
                    onClick={() => setSearchRegex((v) => !v)}
                  >
                    .*
                  </WorkspaceButton>
                  <WorkspaceButton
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
                            align: "center",
                          });
                        });
                      }
                    }}
                  >
                    ☷
                  </WorkspaceButton>
                  <WorkspaceButton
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
                  </WorkspaceButton>
                </div>
              )}

              {/* VIRTUALIZED SEARCH RESULTS */}
              {searchOpen && searchResultsOpen && (
                <div ref={searchResultsScrollRef} className="search-results" aria-label="Resultados da busca">
                  <div className="search-results-inner" style={{ height: `${virtualizer.getTotalSize()}px` }}>
                    {virtualizer.getVirtualItems().map((item) => {
                      const match = searchMatches[item.index];
                      if (!match) return null;
                      const doc = cmViewRef.current?.state.doc;
                      const line = doc ? doc.lineAt(match.from) : null;
                      const lineNumber = line
                        ? line.number
                        : activeFile.content.slice(0, match.from).split("\n").length;
                      const start = line
                        ? line.from
                        : activeFile.content.lastIndexOf("\n", match.from - 1) + 1;
                      const end = line
                        ? line.to
                        : activeFile.content.indexOf("\n", match.to) < 0
                          ? activeFile.content.length
                          : activeFile.content.indexOf("\n", match.to);
                      const snippet = activeFile.content.slice(start, Math.min(end, start + 220)).trim();

                      return (
                        <WorkspaceButton
                          key={item.key}
                          type="button"
                          className="search-result"
                          style={{ transform: `translateY(${item.start}px)` }}
                          data-active={String(item.index === searchIndex)}
                          onClick={() => goToSearchResult(item.index)}
                        >
                          <span className="search-result-line">L{lineNumber}</span>
                          <span className="search-result-snippet">{snippet}</span>
                        </WorkspaceButton>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* EDITOR CONTAINER */}
              <div className="editor-area" data-mode={editorMode}>
                <div
                  id="editor"
                  ref={editorContainerRef}
                  aria-label="CodeMirror 6"
                  style={{ display: editorMode === "cm6" ? "block" : "none" }}
                  data-nowrap={String(!wordWrap)}
                />
                {editorMode === "fallback" && (
                  <textarea
                    id="fallback"
                    ref={fallbackTextareaRef}
                    aria-label="Editor básico de código"
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    autoComplete="off"
                    style={{ display: editorMode === "fallback" ? "block" : "none" }}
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
                      const left = e.currentTarget.value
                        .slice(0, e.currentTarget.selectionStart || 0)
                        .split("\n");
                      setCursorPos({ line: left.length, col: left.at(-1).length + 1 });
                    }}
                  />
                )}
              </div>
            </>
          )}
        </section>
      </main>

      {/* FOOTER */}
      <footer className="footer">
        <span id="status" role="status">
          {`${activeFile.name} · ${lineCount} linhas · ${activeFile.content.length.toLocaleString(
            "pt-BR",
          )} caracteres · ${editorMode === "cm6" ? "CM6" : "modo texto"}${
            activeFile.status === "loading" || activeFile.status === "queued"
              ? " · Carregando…"
              : activeFile.status === "error"
                ? ` · Erro: ${activeFile.error}`
                : ""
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
