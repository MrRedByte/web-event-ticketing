# Capacity Planning and Load Results

## 1. Workload model

The load test simulates a ticket-release burst:

- N members are prepared in the same database;
- each member logs in once;
- each member sends **one** hold request for **one** seat in a 100%-available ring of a fresh event with exactly N seats;
- after all holds, each reservation is confirmed once, which charges the mock gateway and issues one ticket;
- all requests in a level are launched simultaneously (`Promise.all`), which is a deliberately harsh burst rather than a smooth arrival process.

Levels: **25, 100 and 250 concurrent members**. Override with `LOAD_LEVELS=10,50,200 npm run load`; set `LOAD_CONFIRM=0` to skip payment.

### Test environment

| Item | Value |
| --- | --- |
| Node.js | v24.22.3 |
| OS | Linux 7.3.8 (Fedora 45 kernel) |
| CPU | AMD Ryzen 7 4800H, 16 logical CPUs |
| RAM | 15 GB |
| Database | SQLite file, WAL, foreign keys on, `busy_timeout=5000` |
| Write path | Serialized `BEGIN IMMEDIATE` transactions in one Node process |
| Payment | Bundled mock gateway in the same process, loopback HTTP |
| Client | The same Node process issues `fetch` calls; no external network |
| Data | Fresh temporary database per run; user creation and login excluded from hold latency |

The recorded numbers are from `npm run load` on 2026-12-14 and are stored in `docs/evidence/load-test.json`. Do not compare raw throughput across different machines.

## 2. Results

### Hold requests (seat allocation)

| Level | p50 | p95 | p99 | max | Throughput | Wall time |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 25 | 193 ms | 281 ms | 288 ms | 288 ms | 85.0 req/s | 294 ms |
| 100 | 465 ms | 798 ms | 841 ms | 841 ms | 117.5 req/s | 851 ms |
| 250 | 1144 ms | 2265 ms | 2354 ms | 2354 ms | 104.9 req/s | 2383 ms |

### Confirmations (payment + tickets)

| Level | p50 | p95 | p99 | max | Throughput | Wall time |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 25 | 251 ms | 339 ms | 352 ms | 352 ms | 72.0 req/s | 347 ms |
| 100 | 735 ms | 1028 ms | 1128 ms | 1128 ms | 94.3 req/s | 1061 ms |
| 250 | 1721 ms | 2421 ms | 2567 ms | 2567 ms | 100.1 req/s | 2498 ms |

### Process usage per level

CPU and RSS are sampled with `process.cpuUsage()` / `process.memoryUsage()` around the whole level (event creation, user creation, logins, holds and confirmations).

| Level | Level wall | User CPU | System CPU | RSS start | RSS end |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 25 | 4.26 s | 4.44 s | 0.16 s | 92 MB | 208 MB |
| 100 | 11.87 s | 11.90 s | 0.35 s | 208 MB | 274 MB |
| 250 | 29.65 s | 29.55 s | 0.77 s | 274 MB | 362 MB |

The user-CPU time is approximately equal to wall time at every level, i.e. the process is CPU-bound on roughly **one core** even though 16 logical CPUs are available. RSS growth comes from live reservations, tickets, audit rows and the Node heap; it is not unbounded across levels, but a production process would need monitoring.

### Error and consistency checks

Every level passed:

- all N holds returned `201` (capacity was sufficient);
- no unexpected status codes;
- exactly N active allocations;
- no seat allocated twice;
- all confirmations returned `200`;
- exactly one ticket per seat.

The deliberate over-capacity case is covered separately by `npm run verify:con` (20 requests, 1 seat → 1 winner, 19 conflicts).

## 3. Interpretation

- **Throughput saturates around 100–120 holds/s.** The 25-member level has the lowest throughput because fixed overhead and JIT warm-up dominate a short burst; the 100- and 250-member levels are in the same range, showing that adding concurrency no longer increases completed work.
- **Latency grows with burst size** because writes are serialized. At 250 members, p95 hold latency is about 2.3 s. If the service objective is p95 ≤ 1 s for holds, the safe burst size on this machine is roughly **100–150 concurrent members**; beyond that the queue dominates.
- **Confirmations are heavier than holds**: each confirmation adds a gateway round-trip, a second transaction, ticket inserts and several audit rows. At 250 members, confirmation p95 is about 2.4 s and throughput about 100/s.
- **The bottleneck is the single writer, not the network.** The mock gateway is loopback and fast; user CPU tracks wall time. SQLite permits only one writer, and the application intentionally serializes write transactions to avoid `SQLITE_BUSY`. Reads (event lists/details) use WAL and are not the limiting factor in this workload.
- **No memory leak signal**: RSS rises as more rows are retained, then stabilizes at the end of each level; there is no repeated-level trend in this single run. A longer soak would be needed to make a leak claim.

## 4. Capacity estimate

For this machine and this one-process design:

| Metric | Estimate | Basis |
| --- | --- | --- |
| Sustained hold throughput | ~100–120 requests/s | Plateau at 100/250 levels |
| Sustained confirmation throughput | ~70–100 requests/s | Confirmation measurements |
| Safe synchronized burst | ~100–150 members with p95 hold < 1 s | 100-level p95 798 ms; 250-level 2265 ms |
| Writer parallelism | 1 | SQLite and the process mutex |
| Reader parallelism | Several (WAL) | Not saturated by this test |

These are not promises for a production service. They describe a single Node process on a developer laptop with a local SQLite file, which is the stated deployment scope. A real release would also include login/traffic mix, read-heavy browsing, payment latency and background sweeps.

## 5. Improvement options

| Option | Effect | Cost |
| --- | --- | --- |
| PostgreSQL with row locks/unique constraints | Removes SQLite single-writer ceiling; allows multiple app instances | External service, migration |
| Multiple Node workers + shared DB | Uses more cores; needs distributed coordination or DB constraints only | More operational complexity |
| Dedicated payment service / connection pool | Prevents slow payment responses from occupying app capacity | Network reliability work |
| Cache event availability reads | Reduces read load, not the write bottleneck | Staleness/complexity |
| Batch or queue seat holds | Smooths bursts; changes UX semantics | Fairness and queue design |
| Reduce audit writes per action | Fewer writes per confirmation | Weakens AUD evidence; not recommended |
| Tune SQLite (`synchronous=NORMAL`, larger cache) | Marginal latency improvement | Durability trade-off |

The chosen scope prioritizes correctness and reproducibility. The unique active-seat constraint and transaction boundaries transfer directly to PostgreSQL; the in-process mutex is the only piece explicitly tied to a single process.

## 6. How to reproduce

```bash
npm ci
npm run load                 # 25, 100, 250
LOAD_LEVELS=50,150 npm run load
LOAD_CONFIRM=0 npm run load  # holds only
npm run verify:con           # over-capacity correctness evidence
```

`docs/evidence/load-test.json` includes the environment block, per-level latency percentiles, throughput, CPU/RSS and consistency counts.
