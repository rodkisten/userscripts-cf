# Headless Code Surface

Status: planned, after runtime startup stabilization (PR #174).

- Shared headless core for editor, read-only preview and syntax highlighting.
- Framework-independent state and behavior; optional React adapter and theme tokens.
- Native pre/code preview by default; no editor dependency in read-only bundles.
- Optional lazy highlighter and editor adapters; preserve single-file userscript distribution.
- Support selection, copy, line numbers, wrapping, language selection and accessible keyboard interaction.
- Keep editing features (undo, selection, IME) separate from preview; do not reinvent a full editor prematurely.
- Benchmark startup, bundle bytes, memory and typing latency on Safari and Chromium.
- Integrate Source Inspector, Diagnostic Workbench, Studio and Page REPL incrementally.
