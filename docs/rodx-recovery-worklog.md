# RodX recovery work log

Goal: restore mounting on X without removing existing functionality; raw rodx-studio.user.js must be below 6,000,000 bytes.

## Implemented (not yet validated)

- [x] Audit Vite/Rolldown and page payload serialization.
- [x] Compact local file banners (10c21a9).
- [x] Dependency-only whitespace transform (e52fc31).
- [x] Raw distribution budget (d964d0d).

## Pending

- [ ] Verify Oxc options and whether Rolldown re-expands transformed dependencies.
- [ ] Measure final bytes and largest retained modules; preserve license notices.
- [ ] Verify local banners survive final output.
- [ ] Trace bootstrap, routing, DOM host, shadow root, React root and first render.
- [ ] Route selector misses and captured exceptions to Inspector events.
- [ ] Regression tests, CI and preview on X.

No functionality intentionally removed. No build or browser verification yet.

## Subsequent implementation (unverified)

- [x] Page-world boot acknowledgement and exception reporting (0a9473f).
- [x] React host/root/portal commit diagnostics (ec16bd1).
- [x] Lifecycle diagnostic contract and URL payload (ae2595a, c8b1016); verify both emitters.
- [x] Selector miss counts and native exception reporting (1784844, 6a1d7ea).
- [x] Context-aware getElementById (8dec8e1, 59db457, 4be6297).
- [x] Conservative context-free literal document selector probe (3946f9a, 8bda40e).
- [ ] Dynamic selectors, element receivers, closest and optional chains: preserve evaluation order, receiver binding and short-circuiting.
- [ ] Verify Inspector accepts and displays lifecycle events, including events emitted before Inspector startup.
- [ ] Run compiler tests, typecheck, build and measure raw distribution. No browser mount or size success claimed.

## RodVendor experiment

Opt-in sandbox-only externalization: ROD_VENDOR=1, ROD_VENDOR_EDITOR=1, ROD_VENDOR_TYPESCRIPT=1. Page world stays bundled. Vendors use content-addressed IIFEs and generated @require metadata. Run pnpm test:vendor, then the experimental build and pnpm bundle:sizes. The 6 MB budget applies to the main standalone file, not total installation bytes. Safari compatibility, editor identity across all resolved versions, hosting retention, and full build results remain unverified.
