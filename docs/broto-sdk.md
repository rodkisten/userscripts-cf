# Broto SDK

New userscripts should use `defineScript` from `@/runtime/broto/sdk.js`. The existing runtime and manifests remain supported during migration.

```tsx
export default defineScript({ id: "example", setup({ui, log}) { log.info("ready"); ui.mount(<App />); } });
```

`ui.mount` owns a shadow host, styles, React mount and cleanup. Targets can be selectors or functions; missing targets are retried on DOM/navigation changes. `watch` subscribes to coalesced DOM and navigation changes. `ctx` preserves existing storage, HTTP and other capabilities. `log` emits the existing diagnostic event protocol.

## Migration and removal gates

- X2 is the first consumer; validate its panel, navigation and profile mounts.
- Migrate remaining scripts incrementally; do not remove legacy entrypoints or manifests until all consumers and build tooling have migrated.
- Search for `!!! LEGACY COMPATIBILITY` to locate temporary contracts.
- Future work: automatic manifest/version generation, CLI scaffolding, static capability analysis for SDK consumers, independent Dock bundle and event replay.
- Verify unit tests, typecheck, distribution and real Safari navigation before removing compatibility code.
