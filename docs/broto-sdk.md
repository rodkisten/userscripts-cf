# Broto SDK

New userscripts should use `defineScript` from `@/runtime/broto/sdk.js`. The existing runtime and manifests remain supported during migration.

```tsx
export default defineScript({
  id: "example",
  metadata: { name: "Example", matches: ["https://example.com/*"], unified: false },
  setup({ ui, log }) {
    log.info("ready");
    ui.mount(<App />);
  },
});
```

`ui.mount` owns a shadow host, styles, React mount and cleanup. Targets can be selectors or functions; missing targets are retried on DOM/navigation changes. `watch` subscribes to coalesced DOM and navigation changes. `ctx` preserves existing storage, HTTP and other capabilities. `log` emits the existing diagnostic event protocol.

## Explicit recovery

The callable handle returned by `ui.mount()` still disposes the mount. Its `retry()` method explicitly replaces the React portal while retaining the managed shadow host. Use it from an intentional recovery action, not a DOM observer or an automatic error loop. A retry resets component-local React state. Disposed mounts cannot be retried.

## Diagnostic attribution

Global window errors, resource failures, unhandled rejections and page-wide network observations without verified ownership are recorded as `page/global`, with an empty `scripts` array. This means unknown ownership, not proof that the host page caused the error. Explicit script diagnostics retain their owner. Existing historical records are not rewritten.

## X2 architecture pilot

X2 is isolated from other userscripts. Its current dependency direction is entrypoint → setup → UI/state/API; UI may use state, API and primitives; primitives may use styles. State and API do not import other X2 modules. The AST test in `build/rod-ast.test.mjs` checks this policy recursively for production modules, including literal dynamic imports. New modules require explicit classification. Core and runtime cannot import X2. Both relative paths and the @/ alias are normalized. Computed imports and other aliases are not yet covered. Keep the existing layout until the policy has been validated.

## Migration and removal gates

- X2 is the first consumer of both SDK lifecycle and inline metadata. Its old manifest has been removed; all URL patterns, grants, connect hosts and sandbox settings are preserved. Validate its panel, navigation and profile mounts.
- Migrate remaining scripts incrementally; do not remove legacy entrypoints or manifests until all consumers and build tooling have migrated.
- Search for `!!! LEGACY COMPATIBILITY` to locate temporary contracts.
- New scripts: `pnpm broto create example 'https://example.com/*'` generates one SDK entry and registers version 0.1.0. The old `pnpm new` command remains an alias. Supply multiple quoted match patterns to target multiple sites; add `--headless` for a non-React `index.ts`. The scaffold rejects existing IDs and serializes registry writes using an exclusive lock and atomic replacement. A lock left by a forcibly terminated process must be removed manually after confirming no scaffold is running.
- Static `metadata` in `defineScript` replaces manifest.js for new scripts. The build parses literals without executing browser code. Existing manifest.js takes precedence during migration.
- Capability audit: `build/sdk-runtime-usage.mjs` recognizes inline `setup({ui,ctx})` and imported functions typed with `BrotoScriptContext`. `ui` selects the React root; nested `ctx.*` keeps the required runtime features. Unverifiable or escaped contexts conservatively select the full runtime.
- Type-only imports/exports are excluded from the runtime dependency graph; they never contribute executable capabilities.
- !!! LEGACY COMPATIBILITY: preserve the SDK-adapter exclusion from consumer capability analysis until the old runtime contract is removed. It prevents framework internals from masquerading as script features.
- Future work: measured bundle footprint and migration of existing manifests. Dock changes are explicitly outside this PR.
- Verify unit tests, typecheck, distribution and real Safari navigation before removing compatibility code.
