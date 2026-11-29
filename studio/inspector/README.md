# Rod Inspector / Inspektor

> Developer documentation for the Studio workspace and its live userscript bridge.
> Implementation baseline: c7f3e7b1036f. Features described here are source-level implementations; successful CI, deployment and Safari interoperability are not implied.

## 1. Overview

The Inspector has two cooperating applications: **Inspektor**, a userscript running on the inspected page, and **RodCodeWorkspace**, a React workspace embedded in the Studio. The workspace also operates independently as a source editor and dependency explorer. It is not the separate `dom-inspector` userscript.

Production workspace: [Open Inspector](https://userscripts-playground.migos.club/design-system.html#dom-inspector).

```mermaid
flowchart LR
  Page[Inspected page] --> Runtime[Userscript runtime]
  Runtime --> Local[Local event bus]
  Runtime --> Shared[Shared event bus]
  Page --> Capture[DOM / network / console observers]
  Local --> Capture
  Shared --> Capture
  Capture --> Script[Inspektor]
  Script <-->|postMessage v1| Bridge[Studio bridge]
  Bridge --> Workspace[RodCodeWorkspace]
  Workspace --> Editor[CodeMirror 6]
  Workspace --> DOM[DOM tree]
  Workspace --> Panels[Network / Console / Events / Diagnostics]
  Panels --> Object[UAI ObjectInspector]
```

## 2. Source map

| File | Responsibility |
| --- | --- |
| [Userscript entry](../../src/userscripts/inspektor/index.ts) | Lifecycle, local panel, capture, popup, picker and command handling |
| [InspektorPanel](../../src/userscripts/inspektor/InspektorPanel.tsx) | Local userscript UI |
| [Protocol](../../src/shared/inspector/protocol.ts) | Canonical URL, origin, envelope, types and message validation |
| [Structure](../../src/shared/inspector/structure.ts) | Bounded DOM capture, stable IDs, reconstruction and reconciliation |
| [Local event bus](../../src/runtime/events/event-bus.js) | Scoped event delivery and diagnostic metadata |
| [Shared event bus](../../src/runtime/events/shared-events.js) | Document and optional broadcast transport |
| [Studio entry](../entry.tsx) | Studio integration and workspace routing |
| [Workspace](./index.tsx) | Editor, project orchestration, bridge, tabs and DOM state |
| [Project state](./useProjectState.ts) | File map, open tabs, active file and URL inputs |
| [Helpers](./helpers.ts) | URL decoding, language detection, dependency discovery and DOM paths |
| [Editor](./editor.ts) | CodeMirror language extensions and highlighting |
| [DOM tree](./DomTreeItem.tsx) | Single virtualized tree row presentation |
| [Activity panels](./ActivityPanels.tsx) | Network, Console, Events and Diagnostics |
| [Events panel](./EventsPanel.tsx) | Search, filters, pause and clear |
| [Event filters](./eventFilters.ts) | Pure filtering logic |
| [Workspace styles](./workspace.css) | Scoped legacy workspace CSS and semantic theme tokens |
| [ObjectInspector](../../src/runtime/react-ui/uai/object-inspector.tsx) | Shared expandable object renderer |

## 3. Operating modes and inputs

### Standalone workspace

Open the production URL directly. The editor supports HTML, JavaScript, TypeScript, CSS, JSON, Markdown and plain text, language detection, tabs, source search, formatting and remote dependency discovery. Remote URL loading is subject to browser CORS and HTTP(S) restrictions. The workspace is not a privileged browser debugging protocol.

The URL fragment is the import interface. The reserved fragment `#dom-inspector` opens the workspace without importing code. Other fragments may contain:

| Field | Meaning |
| --- | --- |
| code / b64 / base64 | UTF-8 source encoded as Base64 or Base64URL |
| url | Remote source URL |
| lang | Language override; defaults to auto |
| name | Suggested filename |
| base | Base URL for resolving relative dependencies; query-string base is also supported |

Examples:

```text
https://userscripts-playground.migos.club/design-system.html#url=https%3A%2F%2Fexample.com%2Findex.html&lang=html
https://userscripts-playground.migos.club/design-system.html#code=PGgxPkhlbGxvPC9oMT4&lang=html&name=index.html
```

Generate an import URL without manually encoding Unicode:

```js
const bytes = new TextEncoder().encode("<h1>Hello</h1>");
const code = btoa(Array.from(bytes, b => String.fromCharCode(b)).join(""))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const url = new URL("https://userscripts-playground.migos.club/design-system.html");
url.hash = new URLSearchParams({ code, lang: "html", name: "index.html" }).toString();
```

Do not put secrets in import URLs. Base64 is encoding, not encryption. Source import is separate from the live bridge.

### Connected mode

1. Install the current Inspektor userscript and open a matching page.
2. Open Inspektor from the runtime Dock or its launcher.
3. Use the external workspace action. The script calls window.open with the canonical URL.
4. The workspace sends ready to its opener.
5. The userscript sends a snapshot, then streams updates.
6. Use the DOM picker to select an element on the original page.

The old rod.migos.club origin is no longer the canonical endpoint. Old installed builds must be updated; a redirect alone does not fix origin checks.

## 4. Transport and wire protocol

```mermaid
sequenceDiagram
  participant U as Userscript
  participant S as Studio popup
  U->>S: window.open(canonical URL)
  S->>U: ready
  U->>S: snapshot(session, structure, histories)
  loop Live capture
    U->>S: event(session, channel, data)
    U->>S: structure(session, structure)
  end
  S->>U: pick
  U->>S: selection(session, selector, path)
  S->>U: highlight(selector)
```

Messages from userscript to Studio use an envelope:

```json
{"rodInspector":1,"payload":{"kind":"event","session":"session-uuid","channel":"events","data":{"kind":"runtime-event","scope":"local","name":"rodx:settings:change","namespace":"rodx","listeners":2,"time":"2026-11-28T12:00:00Z"}}}
```

Commands use a flat envelope:

```json
{"rodInspector":1,"kind":"highlight","selector":"#example"}
```

| Direction | Kind | Fields / behavior |
| --- | --- | --- |
| Studio → script | ready | Requests initial snapshot |
| Studio → script | pick | Starts page element selection |
| Studio → script | highlight | CSS selector; scrolls matching element into view |
| Script → Studio | snapshot | session, url, title, time, userAgent, html, optional structure, network, console, optional events |
| Script → Studio | structure | session and complete bounded structural tree |
| Script → Studio | event | session, channel (network / console / events), data |
| Script → Studio | selection | session, selector, optional tag, attribute names and numeric element path |

The script creates a UUID per initialization. The Studio accepts messages from window.opener with HTTP(S) origins and pins the first snapshot origin and session. The userscript checks the exact Studio origin and popup window reference. The initial ready uses a wildcard because the opener origin is not known yet; subsequent pick/highlight commands target the pinned origin. Validation in readPayload/readCommand includes bounded recursive structural checks, history limits, session length and selection path checks. Event data remains loosely typed; this is not an authentication layer. The page and opener are not trusted security principals.

## 5. Capture and lifecycle

The script registers the Dock action, mounts its local React UI through ctx.ui, and maintains bounded in-memory histories. Network and console observers are registered using existing runtime helpers. Cleanup stops observers, clears pending timers, removes the launcher and unmounts UI. Picker listeners are removed on selection, Escape or disposal.

| Channel | Capture | Limits / caveats |
| --- | --- | --- |
| Network | fetch and XHR method, URL, status, duration, content types, errors; fetch bodies | XHR body deliberately omitted; fetch body capture capped at 120,000 characters |
| Console | Console level, arguments, time, window errors and unhandled rejections | Best-effort serialization and redaction |
| Events | Runtime local/shared emissions, namespace, scope, listener count where available, transport | Metadata only; no event payload |
| DOM | Element tags, children, synthetic stable IDs | 3,000 elements, 40 levels; no text or attribute values |

Each userscript history holds at most 400 records; Studio histories hold at most 600 records per channel. No persistent history or backend ingestion is implemented by this bridge.

## 6. DOM capture and reconciliation

`captureStructure` walks element children and assigns synthetic IDs using a WeakMap. It never serializes raw HTML, input values, text nodes or attribute values. The selection message additionally contains a CSS selector, tag, attribute names and child-index path. Selectors may themselves expose IDs or other identifying information.

```json
{"tag":"html","id":"1","children":[{"tag":"body","id":"2","children":[{"tag":"main","id":"3","children":[]}]}]}
```

A MutationObserver watches childList changes in the subtree and coalesces notifications into a 750 ms timer while a popup is open. The wire still sends a complete bounded tree, not patches. Studio reconstructs a detached document, then reconciles later snapshots by synthetic ID, reusing matching elements and retaining surviving selection/expansion references. The synthetic data-rod-node-id attribute is generated locally for reconciliation, not copied from the page.

Selection resolves by selector or child-index path; structural snapshots do not preserve original attributes, so selector resolution is limited. Highlight currently uses the original CSS selector, not the synthetic ID. Shadow roots, iframe documents, text/attribute changes and full computed styles are not covered by this structural capture.

### Virtualized DOM rendering

VirtualDomTree flattens expanded branches into visible rows and uses TanStack Virtual Core with 28px rows and 10-row overscan. Stable node identity supplies item keys; remote revision changes invalidate the flattened list. Search results use the same renderer. Only viewport rows and overscan mount; the bounded remote tree still resides in memory.

## 7. Userscript Events Inspector

Instrument the existing APIs rather than adding a second event bus:

```ts
ctx.events.emit("settings:change", { theme: "dark" });
ctx.events.shared.emit("relay:send", { id: "example" });
```

Local emissions publish diagnostic metadata even when there are no listeners. Shared emissions and incoming BroadcastChannel delivery publish metadata through the shared bridge. The diagnostic event name is rod-events:inspector; Inspektor subscribes using ctx.listen. Raw event detail is intentionally not copied into this diagnostic event.

The Events panel supports case-insensitive multi-term search across name, namespace, scope and transport, local/shared filtering, namespace filtering, expandable ObjectInspector rows, pause/resume and clear. Pause drops new streamed events in Studio; it does not stop capture in the source page. Clear only clears Studio history; a later snapshot can restore source history. Shared namespaces are not necessarily unique userscript identities. Listener registration/removal, payload inspection and replay are not implemented.

### Virtualized activity panels

Network, Console and Events share VirtualActivityList, using TanStack Virtual Core with dynamic row measurement, 36px initial estimates and eight-row overscan. Expanded record identities are retained while rows leave the viewport; nested ObjectInspector state may reset when the entire activity record unmounts. Filtering precedes virtualization.

## 8. UI architecture

React owns workspace UI state. CodeMirror 6 owns editor state and language extensions. UAI provides shared Button, Input and ObjectInspector components. The latter renders structured values in Network, Console, Diagnostics and remote selection details. Existing workspace CSS is scoped and uses semantic theme tokens; migration to shared Radix/shadcn components is incomplete (native selects remain). The userscript uses the runtime-owned UI mount; the standalone workspace is a Studio page, not a second injected Shadow DOM root.

ObjectInspector virtualizes individual property lists using the existing virtualize, virtualizeAfter, virtualRowHeight, virtualOverscan and virtualMaxHeight options, with dynamic measurement. Expansion paths persist while property rows leave the viewport within the same mounted inspector. Small lists retain normal rendering; existing inspection depth and entry limits still apply.

## 9. Security and privacy

- Do not export raw DOM, form values, page text or event payloads by default.
- Network and console capture can contain private data. Redaction is best effort: sensitive key names and Bearer strings are filtered, but arbitrary strings, URL paths, titles and bodies may still contain secrets. Never assume the output is safe to share.
- The snapshot URL omits query and fragment; network URL sanitization removes credentials and redacts sensitive query keys.
- The bridge is browser-local postMessage, not a backend service. The receiving page still has access to received data.
- Diagnostic CustomEvents are observable/spoofable by page scripts; sandbox interoperability must be verified. Do not treat them as authenticated audit logs.
- Never evaluate received source or payloads as executable code. Keep remote DOM reconstruction detached.
- Prefer explicit user consent for any future richer capture or export.

## 10. Build, test and deployment

From the repository root:

```sh
pnpm install --no-frozen-lockfile
pnpm run test:studio
pnpm run build:studio
pnpm run verify:studio
```

The Studio build uses build/design-system.mjs, Vite and the shared configuration, producing dist/design-system.js (IIFE) and CSS when emitted. Hosting packages the Studio and legacy Inspector redirect. The release workflow includes Studio verification; studio-verify.yml provides PR/manual checks. See [release workflow](../../.github/workflows/release.yml) and [Studio verification](../../.github/workflows/studio-verify.yml).

Unit tests cover helpers, protocol and event filtering. Build success and browser integration must be verified separately; no E2E suite is required.

Manual smoke checklist:

- Open standalone workspace and import a Unicode source fragment.
- Install the updated userscript, open the popup and confirm Diagnostics receives a snapshot.
- Trigger fetch, XHR, console and local/shared runtime events.
- Check filters, pause/resume, clear and ObjectInspector expansion.
- Insert/reorder/remove DOM elements and verify retained expansion and selection.
- Pick an element and request highlight on the source page.
- Close the popup, reopen it, navigate the source page and dispose the userscript.
- Repeat on Safari/iOS with the actual userscript manager; verify opener availability, origin checks and sandbox event delivery.

## 11. Troubleshooting

| Symptom | Check |
| --- | --- |
| Popup does not open | Popup blocker, user gesture, canonical URL, deployed build |
| Diagnostics waits forever | Updated userscript, window.opener, COOP, origin mismatch, ready handshake |
| Events missing | Runtime version, diagnostic event delivery across sandboxes, scope filters, paused state |
| DOM empty | Snapshot structure, bounds, detached document construction |
| Remote source fails | HTTP(S), CORS, base URL and network errors |
| CI fails | Lockfile, dependency installation, Studio tests and Vite build logs |

## 12. Known gaps and next steps

- Actual CI green status and Safari behavior are unverified at this baseline.
- Reconnect/heartbeat and explicit session recovery are not implemented.
- Full snapshots are still transported; introduce versioned deltas and recovery snapshots.
- Add channel-specific event schemas, rate limits and privacy review.
- Add unit coverage for structural reconciliation and transport state.
- Complete stable-ID bidirectional selection and shared UI migration.
- Add opt-in sanitized event payloads and listener lifecycle diagnostics; no replay without explicit safeguards.

When changing the wire contract, update producer, consumer, shared types, validators, tests and this document in the same change.

### Activity follow mode and Material Darker

Activity lists follow the newest record while within 72px of the bottom; scrolling away pauses following and exposes Follow latest. Object expansion is retained by root object identity in a WeakMap across virtual row remounts, not across reloads or replacement snapshots. The workspace uses scoped Material Darker colors and CodeMirror syntax highlighting; ObjectInspector honors its syntaxHighlighting option.

### Transport health

The sender publishes cumulative capture, send, batch and overflow counters, queue depth and last flush duration every second. The workspace retries the ready handshake after five seconds without traffic, checking every three seconds. Recovery is limited to the existing opener and session; a closed or navigated-away source requires reopening. Counters exclude snapshot replay and are not delivery acknowledgements.

### HTTP bodies

Both fetch and XHR capture request and response text up to 120,000 characters per body. Fetch reads clones; XHR supports text and JSON responses. Missing content types are accepted for textual responses. Binary bodies, opaque responses and file contents are not captured. Payloads are held in bounded in-memory history and sent to the configured inspector popup; inspect only pages you are authorized to debug. Bearer redaction remains active and is not a guarantee that all secrets are removed.

### Headers

The Network panel captures bounded Fetch request/response headers and XHR headers explicitly set through setRequestHeader plus response headers visible to getAllResponseHeaders(). Credential-like headers are redacted, at most 100 headers and 4096 characters per value. Browser-injected request headers are not always visible; this is not a wire-level packet capture. The Headers tab separates request and response.
