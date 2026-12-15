# ADR 0003 — Vanilla JavaScript frontend instead of React + Vite

- **Status:** Accepted
- **Date:** 2026-12-14
- **Scope:** frontend technology deviation

## Context

The general specification suggests React + Vite for the SPA. This application has a focused UI: a catalogue, event detail with a ring/quantity form, reservation and ticket lists, a handful of admin tables, and an audit timeline. The backend already serves static assets through Express. The project must be easy to inspect, run and mark on a clean machine.

## Alternatives

1. **React + Vite.** Familiar component model and ecosystem, but adds a build pipeline, a dependency tree and a second toolchain for a UI that is mostly forms and tables.
2. **Server-rendered templates.** Simple, but weaker interactivity for countdowns, filters and admin actions.
3. **Vanilla ES modules + hash router.** Chosen.
4. **Web components.** More ceremony than needed without a component library.

## Decision

- `public/index.html` is the shell; `public/js/app.js` is a small hash router.
- Views are ES modules under `public/js/views/`, each responsible for one route.
- `api.js` wraps `fetch` and cookies; `store.js` owns user/theme state; `ui.js` centralizes escaping, formatting, badges, toasts, error pages and busy buttons.
- Styling uses one CSS file with variables for flat light/dark themes and responsive grids/tables.
- No bundler, no third-party client libraries, no inline scripts. CSP allows only self-hosted scripts.

## Consequences

**Positive**

- Zero frontend build step: `npm start` serves the exact files that are edited.
- Very small dependency surface and easy code review.
- Direct control over security (escaping, CSP) and accessibility markup.
- Fast startup and no source-map/toolchain drift.

**Negative / trade-offs**

- Manual DOM updates and event binding; more discipline is needed to avoid races and leaks.
- No component ecosystem, TypeScript types or hot module replacement.
- The router and state layer are custom and intentionally minimal.
- Automated frontend unit tests are not included; confidence comes from the Puppeteer E2E workflow and integration tests.

## Safeguards

- The router records the active hash and `setContent()` drops writes from a stale view, preventing an old request from overwriting the current page.
- Every view escapes user data through `escapeHtml` before inserting HTML.
- Puppeteer covers the critical member and admin journeys plus a narrow-viewport check.
- `npm run test:e2e` runs against a real Express server, database and mock gateway.

## Verification

- `test/e2e/workflow.test.js` passes: theme toggle, registration, admin event creation, hold, payment, ticket code, cancellation, audit timeline, responsive navigation.
- Manual smoke test: seeded UI loads at `/`, `/js/app.js` serves with 200, mock gateway health is 200.

## Limitations

- No frontend unit/component test suite; regressions outside the E2E path rely on manual checks.
- Accessibility is implemented with semantic HTML, labels and focus styles, but no automated axe audit is included.
- Browser support targets current evergreen browsers (ES modules, `fetch`, CSS variables).
