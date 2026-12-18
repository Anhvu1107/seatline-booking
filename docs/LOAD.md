# Seatline · API benchmark

**45,144 measured requests** across two separate runs. All response counts and state checks passed. Reserve seat A3 and cancel its booking on the next revision.

Measured 2026-12-18 UTC on Windows with Node.js v24.18.0, Intel(R) Core(TM) i7-10750H CPU @ 2.60GHz and 16 GiB RAM.

## Burst workload

| Scenario | Max in flight | Requests | Responses | req/s | p50 ms | p95 ms | p99 ms | max ms |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| read | 16 | 2,000 | 200 × 2,000 | 8,600.9 | 1.65 | 2.81 | 6.33 | 7.97 |
| read | 64 | 5,000 | 200 × 5,000 | 10,550.36 | 5.87 | 6.86 | 10.76 | 13.88 |
| read | 128 | 10,000 | 200 × 10,000 | 10,985.1 | 11.29 | 13.5 | 21.85 | 24.4 |
| mixed | 10 | 5,000 | 200 × 5,000 | 4,823.49 | 1.48 | 2.14 | 2.63 | 5.23 |
| access | 32 | 1,000 | 401 × 500, 403 × 500 | 12,699.82 | 2.34 | 3.42 | 3.97 | 4.54 |
| contention | 16 | 400 | 200 × 25, 409 × 375 | 4,304.4 | 2.33 | 3.7 | 5.24 | 5.81 |

Final version **525**. All 375 conflicts and 1,000 access rejections were expected.

## Multi-account workload

| Scenario | Max in flight | Requests | Responses | req/s | p50 ms | p95 ms | p99 ms | max ms |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| active | 24 | 7,128 | 200 × 7,128 | 712.27 | 3.39 | 11.02 | 13.3 | 18.2 |
| disabled | 24 | 7,224 | 200 × 6,923, 401 × 301 | 721.63 | 3.63 | 9.73 | 11.48 | 15.57 |
| re-enabled | 24 | 7,392 | 200 × 7,084, 401 × 308 | 737.85 | 3.32 | 8.96 | 10.52 | 14.16 |

Final version **115** in a separate, fresh database. The revoked session received 609 HTTP 401 responses while other sessions kept working.

## Run it again

After the installation step in the README, run these commands from the application directory. Each command starts and stops its own API. The scripts accept no target URL, credentials or existing database.

```sh
npm run test:smoke
npm run test:load
npm run test:steady
```

[Workload](../test/load.mjs) · [Full measurements](load.json) · [Multi-account measurements](steady.json)

The driver starts Fastify in a child process on a random loopback port with a temporary file-backed SQLite database in WAL mode. Requests use HTTP keep-alive, real session cookies and CSRF proofs. Responses are parsed before the timer stops. The driver checks expected status codes, one winner per contested version, the final audit event and the final snapshot and report against in-process domain calculations. A timeout, transport failure, unexpected response or mismatched state fails the run. Setup, control calls, account activation and 250 warm-up reads per measured profile are excluded.

### What the rows measure

- **Read** alternates current state and report for a single signed-in Viewer at three concurrency limits. Concurrency counts in-flight requests. It does not represent distinct people.
- **Mixed** runs 500 batches. Each includes nine Viewer reads and one Editor command. The next batch waits for the previous one. This produces 500 accepted writes.
- **Access** attempts 500 anonymous writes and 500 Viewer writes. Exactly 500 responses of each type, 401 and 403, are required. The snapshot must remain unchanged.
- **Contention** submits 25 groups of 16 commands against the same revision using different retry keys. Exactly one must commit in each group, giving 25 successes and 375 expected 409s.
- **Multi-account** uses 23 different Viewer sessions and one Editor session. The driver sends one request per session in each batch, waits 20 ms between batches and writes every eighth batch. A separate Admin disables a Viewer after ten seconds and re-enables it ten seconds later. The original session must receive 401 in both later windows. Other sessions must continue returning 200. Throughput includes the pacing delay. Latency excludes it.
- **CI** uses a smaller smoke profile on each push. The larger workloads run locally and are kept out of the public demo.

### How to read the numbers

Latencies use nearest-rank percentiles in milliseconds across all expected statuses for each row. Results are a single run on a development machine, with possible background activity. Each profile starts from the sample data. The full profile is a short burst and the multi-account profile spans about 30 seconds. Neither measures simultaneous password hashing, TLS, external networks, browser rendering, long-running stability or production capacity. The load generator shares the machine with the server, which has a single SQLite writer and stores a snapshot per revision.
