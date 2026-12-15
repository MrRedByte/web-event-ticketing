# AI-Assisted Work and Engineering Cases

## Tool usage summary

- **Tooling:** an AI coding agent (OpenCode) working directly in the repository, with shell, test, browser and documentation access. No chat transcripts are included.
- **Scope of assistance:** requirements consolidation, schema/API scaffolding, service and route implementation, frontend views, test authoring, evidence scripts, documentation drafts.
- **Human responsibilities:** choosing the domain decisions (numbered seats, tiers, hold duration, mock payment, session auth), reviewing diffs, running the application and browser flows, diagnosing failures, accepting or rejecting fixes.
- **Validation independent of the agent:** the Node test runner, c8 coverage, Puppeteer E2E, verification scripts, load test, manual browser checks and direct SQLite inspection.
- **Ground rule:** AI output was treated as a proposal. Every reported result below was reproduced locally; failing tests and races were investigated rather than papered over.

> Team note: this document contains three engineering cases from the implementation. If the project is submitted by a team, each student must add one case describing their own requirement, agent contribution, inspection, correction and outcome, as required by the course.

## Case 1 — A stale view overwrote the current route

**Requirement:** navigation in a hash-routed SPA must show the page the user selected, even when earlier network requests are still in flight.

**Agent contribution:** implemented the hash router and views that render loading states, fetch data, then replace the content.

**Inspection:** the Puppeteer E2E test occasionally found the admin “New event” form and then lost it before typing. Observing `hashchange`/network ordering showed the sequence: log in → redirect to `#/events` starts a fetch → user navigates to `#/admin/events/new` → the form renders synchronously → the earlier events fetch resolves and overwrites the form.

**Issue:** a late async response from a previous route could replace the current page. This is a correctness and UX bug, not a test flake.

**Correction:** the router records the hash it is rendering (`setActiveRouteHash`); `setContent` drops writes when `window.location.hash` no longer matches. Legitimate self-refreshes (publish, confirm, cancel) keep the same hash and still render. The E2E flow then became deterministic.

**Outcome:** no stale-page overwrite in repeated E2E runs; the guard is small, centralized and documented in `public/js/ui.js` and ADR 0003.

## Case 2 — The submit event shadowed the event data

**Requirement:** holding seats must submit the correct `eventId`.

**Agent contribution:** wrote the event-detail view with a submit handler and a reservation API call.

**Inspection:** the E2E test reached the detail page and clicked “Hold seats”, but never navigated to the reservation. The API log showed a `400` because `eventId` was empty. The submit handler used `event.id`, where `event` was the DOM `submit` event, shadowing the outer `event` variable holding the API data.

**Correction:** renamed the loaded object to `eventData` and referenced `eventData.id`; verified all other references in the view. Added the reservation-navigation assertion to the E2E test so the regression is observable.

**Outcome:** holds redirect to the reservation detail; the fix removed a whole class of confusing failures. Lesson: avoid generic names like `event` in DOM handlers, and let the E2E test assert the user-visible outcome, not just the click.

## Case 3 — SQLite transaction contention and the write queue

**Requirement:** CON demands exactly one winner for the last seat under 20 concurrent requests, with deterministic responses.

**Agent contribution:** implemented `BEGIN IMMEDIATE` transactions, free-seat selection and the unique `(seatId, activeSlot)` index.

**Inspection:** the 20-way concurrency test initially produced `SQLITE_BUSY` / “cannot rollback — no transaction is active” and Sequelize killed connections. Investigation of Sequelize’s SQLite dialect showed it opens a separate connection per transaction, so a one-connection pool does not serialize transactions; several immediate transactions contend on the file lock.

**Correction:** added `withImmediateTransaction` with an in-process promise queue and bounded retry/backoff, while keeping the unique index as the authoritative guard. Kept payment outside the database transaction and re-checked expiry/status atomically before confirming; refunds the charge if the hold lost the race.

**Verification:** 20 concurrent holds now yield exactly 1 × `201` and 19 × `409`, one active allocation and no tickets. The expiry race yields `409 HOLD_EXPIRED`, `EXPIRED`, a refunded payment and a rebookable seat. The load test records the cost: p95 hold latency grows to about 1.7 s at 250 concurrent members.

**Outcome:** correctness guaranteed at the database boundary; throughput and single-process scope documented honestly in ADR 0001 and the capacity report.

## What the agent did not do

- It did not choose the product scope; the human selected tiers, seat limits, stadium sizes, hold duration, authentication model and payment simulator.
- It did not verify its own claims: all test, coverage, browser and load results were re-run locally.
- It did not hide limitations; the SQLite single-writer constraint, non-refunded member cancellations and audit tamper boundary are documented.
- It did not commit or deploy anything without an explicit request.

## Residual risks

- Frontend coverage relies on one E2E workflow plus manual checks.
- Some admin filter branches and the single-ticket endpoint are not directly tested.
- The audit log is not cryptographically anchored.
- The single-process write queue would be invalid in a multi-instance deployment.
