# General Project Specification — EN

## 1\. Goal and outcome

Develop a working full-stack web application for the assigned topic through AI-assisted software engineering. Students must specify requirements, design components, inspect agent-proposed changes, implement, debug, test, measure performance, and explain the result. The team remains accountable for all code and behavior regardless of AI assistance.

**Team size:** one to **three students**. The project contributes **25% of the overall course grade**; examination and tutorial assessment remain separate.

## 2\. Standard technology

- **JavaScript**, ECMAScript modules; **no TypeScript**.
- **Node.js LTS** with **Express** for the HTTP/JSON REST API.
- **React \+ Vite** SPA; React Router where needed.
- **Sequelize** with **SQLite** or another justified/approved relational database.
- Native web APIs (`fetch`, browser storage, etc.) when appropriate.
- **Git** for contribution history and integration.
- An AI coding agent (e.g., Codex), with diff review and independent validation.
- Additional libraries are permitted when justified. Microservices, containers, and paid cloud services are not mandatory.

## 3\. Mandatory functionality

1. At least two roles with distinct permissions, including real server-side authentication and authorization.
2. Related relational entities with integrity constraints.
3. At least three complete user workflows with acceptance criteria.
4. A multistate business workflow with explicit transitions/rules.
5. Server validation, consistent errors, and UI loading/error states.
6. Filtering, sorting, and pagination for at least one relevant collection.
7. One meaningful external API/service integration or an approved substitute with a clear integration contract; local simulated services are acceptable for free, reproducible failure experiments.
8. Responsive frontend; no arbitrary minimum page or endpoint count.

At least one critical **business invariant** must be enforced at the server/database boundary, not merely in the UI.

## 4\. Quality, tests, and coverage

- Automated unit tests for business rules, integration tests for API/persistence, negative validation/authorization tests, and at least one automated end-to-end workflow.
- Explicit tests for topic-critical invariants and assigned architectural-package scenarios.
- Submit **statement coverage** and **branch coverage** for student-authored backend application code.
- **Proposed thresholds:** ≥70% statements, ≥60% branches. These are draft grading thresholds, not proof of correctness.
- Document justified exclusions for generated code, dependencies, migrations, and configuration.
- Briefly identify important untested behavior and associated risk.

## 5\. Baseline performance and capacity planning

Each topic defines data volume, concurrent clients, workload mix, and latency/error objectives. Run a reproducible load test (e.g. k6 or Artillery) at **three load levels**; report throughput, p50/p95 latency, errors, and observable resource usage, with the test environment recorded. Estimate sustainable capacity against the stated service objective and identify a likely bottleneck. **Do not compare raw RPS across different students' machines.** SCL adds deeper saturation analysis and optimization.

## 6\. Baseline security

Never store plaintext passwords. Protect secrets, validate untrusted input, enforce permissions on sensitive operations and objects, and prevent data disclosure through responses or logs. Use database constraints and parameterized queries. Document CORS, cookies/tokens, and error-handling policy. **SEC** adds OWASP ZAP scanning and remediation evidence; scanners do not replace manual authorization testing. Security tests must only target controlled/authorized instances.

## 7\. Injected architectural challenges

Every topic assigns **exactly two mandatory packages** listed in its topic sheet. These add to, rather than replace, baseline requirements. Each package requires a concise architectural decision record (ADR: problem, alternatives, selection, experiment/test, limitations). Complexity for its own sake is not rewarded.

## 8\. AI-assisted work and individual accountability

Submit a concise AI tool usage summary and **one significant engineering case per student**: requirement, agent contribution, inspection, issue/limitation or verification, correction, and outcome. Full chat transcripts are not required. Each student must explain important code paths, their contribution, and their tests.

## 9\. Git, delivery, reproducibility

Use a shared repository with incremental commits, identifiable contributions, and reviewable integration. Include `README.md`, secret-free `.env.example`, lockfile, and setup, database/seed, run, tests, coverage, load-test, and production-build/start instructions. Reproducible local/containerized production-mode deployment is acceptable if public hosting is impractical. Paid services are not required.

**Minimum docs:** `docs/requirements.md`, `docs/architecture.md`, `docs/adr/`, `docs/testing.md`, `docs/capacity.md`, `docs/ai-usage.md`, `docs/packages/`. Code organization is flexible.

## 10\. Milestones

| Milestone                       | Verifiable deliverables                                                                                                                                                                         |
| :------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **M1 — Analysis/design** | Repository and team; requirements/roles/workflows; invariants; initial schema and API; architecture sketch; alternatives for both packages; workload assumptions; test plan; runnable skeleton. |
| **M2 — Backend/tests**   | Working API/persistence; baseline security; core rules; unit+integration tests; initial coverage report; first verifiable architectural scenario.                                               |
| **M3 — Final delivery**  | Integrated application; E2E test; both packages verified; coverage and gap analysis; load and capacity report; ADRs; docs; demonstration and individual contributions.                          |

**There is no surprise instructor-issued final change request**. Mandatory scenarios are published in advance. Exact milestone dates are announced separately.

## 11\. Proposed grading (100 project points)

| Criterion                                               |        Points |
| :------------------------------------------------------ | ------------: |
| Core features and business correctness                  |            30 |
| Architectural package 1: solution, tests, reasoning     |            20 |
| Architectural package 2: solution, tests, reasoning     |            20 |
| Test quality, overall coverage, gap analysis            |            10 |
| Git, collaboration, AI process, individual contribution |            10 |
| Docs, baseline capacity, reproducibility, defense       |            10 |
| **Total**                                         | **100** |

Internally, each package is assessed for correct behavior (40%), reproducible verification (30%), architectural reasoning (20%), and evidence/limitations (10%). Non-running systems cannot receive full functionality credit, but demonstrable partial components may be assessed. Exact late penalties and grade caps will be announced before M1.

---

# Architectural Challenge Packages — EN

## Composition rule

**Project \= general specification \+ domain topic sheet \+ exactly two mandatory packages.** These packages are reusable requirement sets, not prebuilt NPM modules. Both must be implemented in the same application and independently verified. Each requires a concise ADR, executable tests, and measurable evidence. Core functionality, testing, coverage, baseline security, and lightweight capacity testing remain mandatory for all projects. SCL adds capacity optimization; SEC adds ZAP scanning.

## CON — Concurrency and Consistency

**Injected requirement:** Concurrent operations against a shared limited resource; integrity enforced by server/database.

**Required verification:** At least 20 concurrent requests against insufficient capacity; verify responses and persisted state; no over-allocation.

**Decisions to discuss:** Transactions, constraints, atomic operations; SQLite limitations.

## AUD — Auditability and Reconstruction

**Injected requirement:** Record important events with actor, time, target, action, and outcome.

**Required verification:** Reconstruct object history; prevent ordinary users from modifying audit records.

**Decisions to discuss:** Transactional audit, events, and limits of log integrity.

## Assessment and boundaries

Each package uses the same rubric: correct implementation 40%, reproducible tests/evidence 30%, alternatives and reasoning 20%, documented limitations 10%. A theoretical write-up alone is insufficient. No mandatory paid services. Attack scenarios and scans target only owned/authorized systems. The instructor may reasonably adjust indicative data volumes/load levels for hardware constraints without eliminating the experiment.

---

# Event Ticketing and Reservations — EN

**Mandatory packages:** `CON` \+ `AUD`
**Common specification:** [`00-general-specifications.md`](http://00-general-specifications.md)
**Package definitions:** [`01-architectural-challenges.md`](http://01-architectural-challenges.md)

## 1\. Objective

Organizers publish events; users temporarily hold and confirm seats.

## 2\. Minimum functionality

Events, capacities, temporary holds, expiration, confirmation, cancellation, tickets, and administration.

## 3\. Critical invariants and rules

A seat cannot be assigned to two valid tickets; expiration and confirmation cannot create duplicate allocations; critical changes are audited.

## 4\. Data and workload scenario

200 reservations in a demonstration session; at least 20 competing requests against insufficient capacity; holds expire after a configurable test interval.

## 5\. Mandatory package verification

CON: expiration versus confirmation and simultaneous holds; AUD: full ticket lifecycle reconstruction.

## 6\. Common acceptance criteria

- Ordinary users can complete their allowed workflows, but cannot perform privileged operations.
- Automated tests cover critical workflows, permissions, invalid inputs, and invariants.
- Both packages are implemented and backed by reproducible evidence; a description alone is insufficient.
- Coverage report, common load test, and capacity estimate are delivered under the general specification.
- Synthetic seed data, test scripts, an ADR per package, and demonstration instructions are provided.

## 7\. Milestone deliverables

**M1:** use cases, actors, rules, schema, API, workload profile, test plan, and package alternatives.
**M2:** API, persistence, critical rules, and initial tests; first demonstrable package scenario.
**M3:** integrated SPA, completed tests, both packages verified, coverage/performance reports, ADRs, and demonstration.

## 8\. Optional extension

Numbered seats or locally validated QR codes.

**Note:** extensions never replace mandatory requirements and must not require paid services.

---

## Specific requirements

People reserve sits in a stadium.

There are 3 membership tiers: VIP, Regular, Reduced/Discount

The stadion has 3 rings.

Ring 1 the lower one has 20.000 seats.

Ring 2 the middle one has 6.000 seats.

Ring 3 the upper one has 20.000 seats.
