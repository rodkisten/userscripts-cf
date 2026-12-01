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
