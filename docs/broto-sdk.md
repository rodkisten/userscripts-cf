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

## Migration and removal gates

- X2 is the first consumer of both SDK lifecycle and inline metadata. Its old manifest has been removed; all URL patterns, grants, connect hosts and sandbox settings are preserved. Validate its panel, navigation and profile mounts.
- Migrate remaining scripts incrementally; do not remove legacy entrypoints or manifests until all consumers and build tooling have migrated.
- Search for `!!! LEGACY COMPATIBILITY` to locate temporary contracts.
- New scripts: `pnpm broto create example 'https://example.com/*'` generates one SDK entry and registers version 0.1.0. The old `pnpm new` command remains an alias.
- Static `metadata` in `defineScript` replaces manifest.js for new scripts. The build parses literals without executing browser code. Existing manifest.js takes precedence during migration.
- Future work: precise static capability analysis and migration of existing manifests. Dock changes are explicitly outside this PR.
- Verify unit tests, typecheck, distribution and real Safari navigation before removing compatibility code.
