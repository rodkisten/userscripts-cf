import { RodMirrorRenderLab } from "./rodmirror-lab-render";
import { RodMirrorInstancesLab } from "./rodmirror-lab-instances";
import React from "react";
import { RodMirrorPreviewLab } from "./rodmirror-lab-preview";
import { RodMirrorInputLab } from "./rodmirror-lab-input";
import {
  CodeEditor,
  ALL_BUILTIN_EXTENSIONS,
  useCodeEditorValue,
  type EditorDiagnostic,
  type EditorLinkDecoration,
  type HeadlessCodeEditorInstance,
} from "./rodmirror";

// ============================================================================
// 7. KITCHEN SINK EXAMPLE (LINGUAGENS, DIAGNOSTICS & LINKS CLICÁVEIS)
// ============================================================================

type LangShowcase = {
  code: string;
  diagnostics: EditorDiagnostic[];
  links: EditorLinkDecoration[];
};

/** Helper para calcular offsets exatos de substrings no snippet de demonstração */
function spanOf(
  code: string,
  needle: string,
  occurrence = 0,
): [number, number] {
  let idx = -1;
  let from = 0;
  for (let i = 0; i <= occurrence; i++) {
    idx = code.indexOf(needle, from);
    if (idx < 0) return [0, 0];
    from = idx + needle.length;
  }
  return [idx, idx + needle.length];
}

function buildShowcase(): Record<string, LangShowcase> {
  const tsCode = `// TypeScript • Clique nos símbolos sublinhados ou passe o mouse nos erros
import { createClient } from '@acme/sdk'

interface ClusterConfig {
  region: string
  retries: number
}

export async function bootCluster(cfg: ClusterConfig) {
  const client = createClient(cfg.region)
  const timeout: number = "3000ms"
  const deprecatedFlag = true
  return client.connect({ timeout })
}`;

  const jsCode = `// JavaScript • Links para MDN & Diagnostics de runtime
export async function syncWorkers(endpoints) {
  const results = await Promise.all(
    endpoints.map((url) => fetch(url))
  )
  const total = undeclaredCounter + results.length
  return total
}`;

  const jsonCode = `{
  "$schema": "https://orb.dev/schemas/worker.json",
  "name": "edge-router",
  "runtime": "cloudflare-workers",
  "maxRetries": "invalid-number",
  "experimentalFlags": true
}`;

  const goCode = `// Go • Tab em \\t + Links pkg.go.dev + Erros de compilação
package main

import (
	"context"
	"fmt"
)

func StartWorker(ctx context.Context) error {
	unusedPort := 8080
	fmt.Println("Listening on", ctx)
	return nil
}`;

  const rustCode = `// Rust • Tab em 4 espaços + Links doc.rust-lang.org + Borrow/Type errors
use std::collections::HashMap;

fn compute_weights(items: Vec<&str>) -> HashMap<String, usize> {
    let mut map = HashMap::new();
    let count: usize = "not_a_number";
    map.insert(String::from("total"), count);
    map
}`;

  const zshCode = `#!/usr/bin/env zsh
# Zsh • Builtins (zstyle, autoload, setopt) + ShellCheck diagnostics & docs
setopt EXTENDED_GLOB AUTO_CD
autoload -Uz compinit && compinit

zstyle ':completion:*' menu select

deploy_node() {
  local target=$1
  rm -rf $UNQUOTED_PATH/cache
  print -P "%F{green}Deployed to \${target}%f"
}`;

  const bashCode = `#!/usr/bin/env bash
# Bash • set -euo pipefail + Diagnostics
set -euo pipefail

declare -a NODES=("us-east" "sa-east")
for node in "\${NODES[@]}"; do
  echo "Probing $node"
  cd /var/nonexistent_dir
done`;

  const shellCode = `#!/bin/sh
# POSIX sh • Portabilidade & Avisos
APP_ENV="\${APP_ENV:-production}"
if [ "$APP_ENV" == "production" ]; then
  echo "Running in prod"
fi`;

  const build = (
    code: string,
    diags: Array<
      [string, EditorDiagnostic["severity"], string, string, number?]
    >,
    linkDefs: Array<[string, string, string, number?]>,
  ): LangShowcase => ({
    code,
    diagnostics: diags.map(([needle, severity, codeId, message, occ], idx) => {
      const [start, end] = spanOf(code, needle, occ ?? 0);
      return { id: `diag-${idx}`, start, end, severity, code: codeId, message };
    }),
    links: linkDefs.map(([needle, href, title, occ], idx) => {
      const [start, end] = spanOf(code, needle, occ ?? 0);
      return { id: `link-${idx}`, start, end, href, title };
    }),
  });

  return {
    typescript: build(
      tsCode,
      [
        [
          '"3000ms"',
          "error",
          "TS2322",
          "Type 'string' is not assignable to type 'number'.",
        ],
        [
          "deprecatedFlag",
          "warning",
          "TS6133",
          "'deprecatedFlag' is declared but its value is never read.",
        ],
      ],
      [
        [
          "createClient",
          "https://docs.example.dev/sdk/create-client",
          "Docs: createClient(region: string)",
        ],
        [
          "ClusterConfig",
          "https://docs.example.dev/types/cluster-config",
          "Interface: ClusterConfig",
          1,
        ],
      ],
    ),
    javascript: build(
      jsCode,
      [
        [
          "undeclaredCounter",
          "error",
          "ReferenceError",
          "'undeclaredCounter' is not defined in current scope.",
        ],
      ],
      [
        [
          "Promise.all",
          "https://developer.mozilla.org/docs/Web/JavaScript/Reference/Global_Objects/Promise/all",
          "MDN: Promise.all()",
        ],
        [
          "fetch",
          "https://developer.mozilla.org/docs/Web/API/Window/fetch",
          "MDN: fetch()",
        ],
      ],
    ),
    json: build(
      jsonCode,
      [
        [
          '"invalid-number"',
          "error",
          "SCHEMA_TYPE",
          'Expected type "integer" for property "maxRetries".',
        ],
        [
          '"experimentalFlags"',
          "warning",
          "DEPRECATED",
          'Property "experimentalFlags" is deprecated in v2.',
        ],
      ],
      [
        [
          '"https://orb.dev/schemas/worker.json"',
          "https://orb.dev/schemas/worker.json",
          "Abrir JSON Schema oficial",
        ],
      ],
    ),
    go: build(
      goCode,
      [
        [
          "unusedPort",
          "error",
          "CompilerError",
          "unusedPort declared and not used",
        ],
      ],
      [
        [
          "context.Context",
          "https://pkg.go.dev/context#Context",
          "Go pkg: context.Context",
        ],
        [
          "fmt.Println",
          "https://pkg.go.dev/fmt#Println",
          "Go pkg: fmt.Println",
        ],
      ],
    ),
    rust: build(
      rustCode,
      [
        [
          '"not_a_number"',
          "error",
          "E0308",
          "mismatched types: expected `usize`, found `&str`",
        ],
      ],
      [
        [
          "HashMap",
          "https://doc.rust-lang.org/std/collections/struct.HashMap.html",
          "std::collections::HashMap",
          1,
        ],
        [
          "Vec",
          "https://doc.rust-lang.org/std/vec/struct.Vec.html",
          "std::vec::Vec",
        ],
      ],
    ),
    zsh: build(
      zshCode,
      [
        [
          "$UNQUOTED_PATH/cache",
          "error",
          "SC2115",
          'Use "${UNQUOTED_PATH:?}" to ensure this never expands to /cache.',
        ],
        [
          "AUTO_CD",
          "info",
          "ZSH_OPT",
          "Allows changing directory without typing cd.",
        ],
      ],
      [
        [
          "compinit",
          "https://zsh.sourceforge.io/Doc/Release/Completion-System.html",
          "Zsh Manual: Completion System",
          1,
        ],
        [
          "zstyle",
          "https://zsh.sourceforge.io/Doc/Release/Zsh-Modules.html#The-zsh_002fzutil-Module",
          "Zsh Manual: zstyle",
        ],
      ],
    ),
    bash: build(
      bashCode,
      [
        [
          "cd /var/nonexistent_dir",
          "warning",
          "SC2164",
          "Use 'cd ... || exit' in case cd fails.",
        ],
      ],
      [
        [
          "pipefail",
          "https://www.gnu.org/software/bash/manual/html_node/The-Set-Builtin.html",
          "GNU Bash Manual: set -o pipefail",
        ],
      ],
    ),
    sh: build(
      shellCode,
      [
        [
          "==",
          "error",
          "SC3014",
          "In POSIX sh, '==' in place of '=' is undefined.",
        ],
      ],
      [
        [
          '[ "$APP_ENV" == "production" ]',
          "https://pubs.opengroup.org/onlinepubs/9699919799/utilities/test.html",
          "POSIX.1-2017: test utility",
        ],
      ],
    ),
  };
}

const SHOWCASE_DATA = buildShowcase();

function EditorStatusBar({
  editor,
  language,
  diagnostics,
}: {
  editor: HeadlessCodeEditorInstance | null;
  language: string;
  diagnostics: EditorDiagnostic[];
}) {
  const code = useCodeEditorValue(editor);
  const lines = code ? code.split("\n").length : 0;
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  const warnings = diagnostics.filter((d) => d.severity !== "error").length;
  const usingCustomApi = editor?.isUsingCustomHighlights() ?? false;

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: "12px",
        justifyContent: "space-between",
        padding: "7px 12px",
        fontSize: "12px",
        color: "#9ca3af",
        background: "#111318",
        borderTop: "1px solid #262932",
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
      }}
    >
      <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
        <span style={{ color: "#e5e7eb", fontWeight: 600 }}>
          {language.toUpperCase()}
        </span>
        <span style={{ color: errors > 0 ? "#f87171" : "#6b7280" }}>
          ● {errors} {errors === 1 ? "erro" : "erros"}
        </span>
        <span style={{ color: warnings > 0 ? "#fbbf24" : "#6b7280" }}>
          ▲ {warnings} {warnings === 1 ? "aviso" : "avisos"}
        </span>
      </div>
      <div style={{ display: "flex", gap: "12px" }}>
        <span style={{ color: usingCustomApi ? "#34d399" : "#fbbf24" }}>
          {usingCustomApi ? "CSS.highlights (0-DOM)" : "Span Fallback"}
        </span>
        <span>
          {lines}L · {code.length}C
        </span>
      </div>
    </div>
  );
}

function EditorLab() {
  const [editorInstance, setEditorInstance] =
    React.useState<HeadlessCodeEditorInstance | null>(null);

  const [language, setLanguage] = React.useState<string>("typescript");
  const [showDiagnostics, setShowDiagnostics] = React.useState(true);
  const [showLinks, setShowLinks] = React.useState(true);
  const [fontSize, setFontSize] = React.useState(12);
  const [flags, setFlags] = React.useState({ lineNumbers: true, highlightActiveLine: true, useCustomHighlights: true, spellcheck: false, catchTab: true, preserveIdent: true, addClosing: true, history: true });
  const options = React.useMemo(() => ({ useCustomHighlights: flags.useCustomHighlights, spellcheck: flags.spellcheck, catchTab: flags.catchTab, preserveIdent: flags.preserveIdent, addClosing: flags.addClosing, history: flags.history }), [flags]);
  const [lastClickedLink, setLastClickedLink] =
    React.useState<EditorLinkDecoration | null>(null);
  const [hoveredDiag, setHoveredDiag] = React.useState<{
    diag: EditorDiagnostic;
    rect: DOMRect;
  } | null>(null);

  const currentShowcase = SHOWCASE_DATA[language] ?? SHOWCASE_DATA.typescript;
  const activeDiagnostics = React.useMemo(() => showDiagnostics ? currentShowcase.diagnostics : [], [showDiagnostics, currentShowcase]);
  const activeLinks = React.useMemo(() => showLinks ? currentShowcase.links : [], [showLinks, currentShowcase]);

  const handleLanguageChange = (nextLang: string) => {
    setLanguage(nextLang);
    setLastClickedLink(null);
    setHoveredDiag(null);
    const next = SHOWCASE_DATA[nextLang];
    if (next && editorInstance) {
      editorInstance.updateCode(next.code);
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#0b0d11",
        color: "#e5e7eb",
        padding: "12px",
        minWidth: 0,
        WebkitTextSizeAdjust: "100%",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      <div
        style={{
          maxWidth: "880px",
          margin: "0 auto",
          display: "grid",
          gap: "12px",
          minWidth: 0,
          gridTemplateColumns: "minmax(0, 1fr)",
        }}
      >
        <header>
          <h1 style={{ fontSize: "18px", fontWeight: 600, margin: 0 }}>
            Scanner O(n) + CSS Custom Highlight API + Decorations
          </h1>
          <p style={{ fontSize: "13px", color: "#9ca3af", margin: "4px 0 0" }}>
            Zero mutação de <code>innerHTML</code> durante a digitação. Passe o
            mouse nos sublinhados ondulados (erros) ou clique nos símbolos
            sublinhados (links de documentação).
          </p>
        </header>

        {/* Controles */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "12px",
            alignItems: "center",
            padding: "12px",
            background: "#13161d",
            border: "1px solid #262932",
            borderRadius: "8px",
            fontSize: "13px",
          }}
        >
          <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            Linguagem:
            <select
              value={language}
              onChange={(e) => handleLanguageChange(e.target.value)}
              style={{
                background: "#1c202b",
                color: "#e5e7eb",
                border: "1px solid #323746",
                borderRadius: "4px",
                padding: "4px 8px",
              }}
            >
              <optgroup label="Default Extensions">
                <option value="typescript">TypeScript</option>
                <option value="javascript">JavaScript</option>
                <option value="json">JSON</option>
              </optgroup>
              <optgroup label="Systems & Shell Extensions">
                <option value="go">Go</option>
                <option value="rust">Rust</option>
                <option value="zsh">Zsh</option>
                <option value="bash">Bash</option>
                <option value="sh">POSIX sh</option>
              </optgroup>
            </select>
          </label>

          <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <input
              type="checkbox"
              checked={showDiagnostics}
              onChange={(e) => setShowDiagnostics(e.target.checked)}
            />
            Diagnostics (Erros/Avisos)
          </label>

          <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <input
              type="checkbox"
              checked={showLinks}
              onChange={(e) => setShowLinks(e.target.checked)}
            />
            Links Clicáveis (Docs)
          </label>
        </div>

        <section style={{ display: "grid", gap: 8, padding: 12, border: "1px solid #262932", borderRadius: 8, fontSize: 12 }}>
          <strong>Editor props</strong>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {(Object.keys(flags) as (keyof typeof flags)[]).map(key => <button key={key} type="button" aria-pressed={flags[key]} onClick={() => setFlags(old => ({ ...old, [key]: !old[key] }))} style={{ border: "1px solid #475569", borderRadius: 6, padding: "5px 8px", background: flags[key] ? "#373052" : "#13161d", color: "#e5e7eb", fontSize: 11 }}>{key}: {flags[key] ? "on" : "off"}</button>)}
          </div>
          <label>Font size: {fontSize}px <input type="range" min={10} max={18} value={fontSize} onChange={event => setFontSize(Number(event.target.value))} /></label>
          <button type="button" onClick={() => editorInstance?.updateCode(currentShowcase.code)}>Reset example</button>
        </section>

        {/* Banner de feedback quando um link decoration é clicado */}
        {lastClickedLink && (
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "10px 14px",
              borderRadius: "8px",
              background: "rgba(56, 189, 248, 0.10)",
              border: "1px solid rgba(56, 189, 248, 0.35)",
              fontSize: "13px",
            }}
          >
            <div>
              <strong>Link Decoration acionado:</strong>{" "}
              <span style={{ color: "#38bdf8" }}>{lastClickedLink.title}</span>{" "}
              {lastClickedLink.href && (
                <a
                  href={lastClickedLink.href}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: "#93c5fd", marginLeft: "8px" }}
                >
                  Abrir documentação ↗
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={() => setLastClickedLink(null)}
              style={{
                background: "transparent",
                border: "none",
                color: "#9ca3af",
                cursor: "pointer",
              }}
            >
              ✕
            </button>
          </div>
        )}

        {/* Editor Principal */}
        <div
          style={{
            position: "relative",
            border: "1px solid #262932",
            borderRadius: "8px",
            overflow: "hidden",
            background: "#0f1117",
          }}
        >
          <CodeEditor
            lineNumbers={flags.lineNumbers}
            highlightActiveLine={flags.highlightActiveLine}
            options={options}
            editorRef={setEditorInstance}
            language={language}
            extensions={ALL_BUILTIN_EXTENSIONS}
            defaultValue={currentShowcase.code}
            diagnostics={activeDiagnostics}
            links={activeLinks}
            onLinkClick={(link) => setLastClickedLink(link)}
            onDiagnosticHover={(diag, rect) =>
              setHoveredDiag(diag && rect ? { diag, rect } : null)
            }
            style={{
              minHeight: "250px",
              padding: "8px",
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
              fontSize,
              WebkitTextSizeAdjust: "100%",
              maxWidth: "100%",
              overflowX: "auto",
              lineHeight: 1.5,
              caretColor: "#38bdf8",
              tabSize: 2,
            }}
          />
          <EditorStatusBar
            editor={editorInstance}
            language={language}
            diagnostics={activeDiagnostics}
          />
        </div>

        {/* Lista de Diagnostics da linguagem atual */}
        {activeDiagnostics.length > 0 && (
          <div
            style={{
              display: "grid",
              gap: "6px",
              padding: "12px",
              borderRadius: "8px",
              background: "#13161d",
              border: "1px solid #262932",
              fontSize: "12px",
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            }}
          >
            <div style={{ color: "#9ca3af", fontWeight: 600 }}>
              PROBLEMAS DETECTADOS ({activeDiagnostics.length})
            </div>
            {activeDiagnostics.map((d) => (
              <div
                key={d.id}
                style={{
                  display: "flex",
                  gap: "8px",
                  alignItems: "baseline",
                  color:
                    d.severity === "error"
                      ? "#fca5a5"
                      : d.severity === "warning"
                        ? "#fcd34d"
                        : "#7dd3fc",
                }}
              >
                <span>
                  {d.severity === "error"
                    ? "✖"
                    : d.severity === "warning"
                      ? "⚠"
                      : "ℹ"}
                </span>
                {d.code && <span style={{ opacity: 0.75 }}>[{d.code}]</span>}
                <span>{d.message}</span>
              </div>
            ))}
          </div>
        )}

        {/* Tooltip flutuante ao passar o cursor sobre um diagnóstico */}
        {hoveredDiag && (
          <div
            style={{
              position: "fixed",
              left: Math.max(12, hoveredDiag.rect.left),
              top: Math.max(12, hoveredDiag.rect.top - 42),
              zIndex: 50,
              padding: "6px 10px",
              borderRadius: "6px",
              background: "#1e222d",
              border: `1px solid ${
                hoveredDiag.diag.severity === "error" ? "#ef4444" : "#f59e0b"
              }`,
              color: "#f3f4f6",
              fontSize: "12px",
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
              boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
              pointerEvents: "none",
            }}
          >
            {hoveredDiag.diag.code ? `[${hoveredDiag.diag.code}] ` : ""}
            {hoveredDiag.diag.message}
          </div>
        )}
      </div>
    </div>
  );
}

export default function RodMirrorLab() {
  const [tab, setTab] = React.useState("editor");
  return <main className="rm-lab">
    <style>{`
      .rm-lab { min-width:0; max-width:100%; background:#0b0d11; color:#e5e7eb; font:13px system-ui,sans-serif; padding:12px; -webkit-text-size-adjust:100%; }
      .rm-lab * { box-sizing:border-box; }
      .rm-lab h1 {font-size:20px;margin:0 0 4px}
      .rm-lab h2 {font-size:15px;margin:0}
      .rm-lab p {font-size:12px;color:#a1a1aa;overflow-wrap:anywhere}
      .rm-lab button,.rm-lab input,.rm-lab select {font:inherit;color:inherit;background:#15161a;border:1px solid #292b32;border-radius:5px;padding:4px 8px;max-width:100%}
      .rm-lab input:not([type=checkbox]):not([type=range]),.rm-lab select {font-size:16px;min-width:0}
      .rm-lab button {font-size:12px;min-height:28px;cursor:pointer}
      .rm-lab button:hover:not(:disabled) {background:#24262d}
      .rm-lab button:focus-visible,.rm-lab input:focus-visible {outline:2px solid #8b5cf6;outline-offset:2px}
      .rm-lab nav.rm-lab-toolbar {flex-wrap:nowrap;overflow-x:auto;scrollbar-width:thin;border-bottom:1px solid #292b32;padding-bottom:6px}
      .rm-lab nav button {flex-shrink:0;white-space:nowrap;background:transparent;border-color:transparent}
      .rm-lab .rm-preview-toolbar {padding:6px 0;border-bottom:1px solid #292b32}
      .rm-lab [data-rm-row] button {min-height:0}
      .rm-lab [data-rm-row] button:hover {background:#24262d!important}
      .rm-lab button[aria-pressed=true] {background:#25232f;border-color:#514567;color:#e5ddfa}
      .rm-lab button:disabled {opacity:.45}
      .rm-lab-toolbar {display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}
      .rm-lab-panel {min-width:0;border:1px solid #27272f;border-radius:10px;padding:12px;margin:12px 0}
      .rm-lab [role=textbox] {min-width:0;max-width:100%;overflow-x:auto}
    `}</style>
    <header><h1>🪞 RodMirror Lab</h1><p>Headless editor · Native input · Virtual rendering</p></header>
    <nav className="rm-lab-toolbar" aria-label="Lab sections">
      {["editor","input","preview","instances","render"].map(id => <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{({editor:"Editor & props",input:"Input & caret",preview:"Virtual & benchmark",instances:"Instances",render:"Render comparison"} as Record<string,string>)[id]}</button>)}
    </nav>
    {tab === "editor" ? <EditorLab /> : tab === "input" ? <RodMirrorInputLab /> : tab === "preview" ? <RodMirrorPreviewLab /> : tab === "instances" ? <RodMirrorInstancesLab /> : <RodMirrorRenderLab />}
  </main>;
}
