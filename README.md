# Seatline

An interactive cinema seat map with contiguous seat search, atomic reservations and cancellation.

[Open live app](https://anhvu-fullstack.chatgpt-busi-6836.chatgpt.site/apps/seatline-booking/) · [CI results](https://github.com/Anhvu1107/seatline-booking/actions/workflows/check.yml) · [Business rules](src/domain.ts) · [API tests](test/api.test.ts)

![Seatline running with sample data](docs/preview.png)

## Simultaneous bookings

Open two tabs, select the same seats at 19:30 and reserve from the first. The second tab will detect the conflict after synchronization. Try the same seats at 16:30, download a receipt and cancel only that reservation.

Sign in with ChatGPT to try the [live Seatline workspace](https://anhvu-fullstack.chatgpt-busi-6836.chatgpt.site/apps/seatline-booking/). Each account has its own data in Cloudflare D1. Make a change and reload to verify it persists. **Reset sample** restores this project. Use synthetic data only.

[Hosted API and architecture](https://github.com/Anhvu1107/fullstack-showcase/tree/main/hosted) · [Portfolio](https://anhvu-fullstack.chatgpt-busi-6836.chatgpt.site/)

## How it works

The search scores contiguous blocks by row and distance to center. Automatic suggestions keep groups on the same side of each aisle. The server checks every seat and calculates the total from the seating chart inside one write transaction.

The seeded gray seats represent earlier sales and stay locked. This is a single-screen box office with a shared cancellation desk. It does not process payments.

### Engineering notes

A party of four cannot silently become a party of three. If a selection becomes stale, the checkout stays disabled until the operator reviews it. The connected version writes a unique (show, seat) pair for every occupied seat. Booking, occupancy and the retry receipt share one SQLite transaction.

An older booking without a time belongs to the 19:30 show. The database rebuilds the occupancy index from the latest revision when opened. A single revision covers all three shows, so simultaneous unrelated edits may require a retry.

### Reservation flow

```mermaid
sequenceDiagram
    participant U as Seat map
    participant S as Fastify
    participant D as SQLite
    U->>S: Reserve seats for a show + version + key
    S->>D: Acquire writer lock and check receipt
    alt Accepted key seen before
        S-->>U: Current state and original committed version
    else Stale version or unavailable seat
        S-->>U: Conflict or rejected group
    else Valid request
        S->>D: Save snapshot, occupancy and receipt
        D-->>S: Commit
        S-->>U: Confirmed order
    end
```

## Run the standalone Fastify version locally

Use Node.js 24.2 or newer and npm. No external services or API keys are required.

```sh
git clone https://github.com/Anhvu1107/seatline-booking.git
cd seatline-booking
npm ci
npm run build
npm start
```

Open [localhost on port 3000](http://127.0.0.1:3000). Set `PORT` or `DB_PATH` to override the defaults. The local database is `bookings.db`. For a disposable session use `DB_PATH=:memory:`.

## Manage access on the local server

On first launch, use the private code printed by `npm start` to activate `admin`. Choose a 15–128 character passphrase within 30 minutes. Restart to replace an unused setup code. Use **Team** to invite a Viewer or Editor, change access and review the audit log.

The API requires a session. Viewers can read the workspace, Editors can commit changes and Admins can also inspect history and manage the team. The hosted version uses ChatGPT sign-in. Use **Team** there to grant Viewer or Editor access by workspace ID. GitHub Pages forwards visitors directly to that version.

[Setup and HTTP headers](docs/ACCESS.md) · [Enforcement](src/access.ts) · [Access tests](test/access.test.ts) · [Load results](docs/LOAD.md)

<details>
<summary>Team management in the connected app</summary>

![Team and role controls](docs/team.png)

</details>

## Local API

Use an authenticated client for the examples below. POST and PATCH requests require `X-Workspace: 1` and authenticated mutations require the session's `X-CSRF-Token`. Retry keys are scoped to the signed-in account. Only admins can read the history endpoint.


| Request | Result |
| --- | --- |
| GET `/api/bookings` | Latest state and version |
| POST `/api/bookings` | Check the supplied version, apply a command and persist the result |
| GET `/api/bookings/report` | Available seats and new ticket revenue for 19:30 |
| GET `/api/bookings/history` | Latest 30 revisions, operation names and UTC timestamps |

Send the following JSON to `POST /api/bookings` with `Content-Type: application/json` on a fresh database. Use the latest version from GET for later edits.

```json
{
  "version": 0,
  "action": {
    "type": "reserve",
    "seats": [
      "D6",
      "D7"
    ]
  }
}
```

[Fastify](src/server.ts) validates input with Zod. Each write acquires a SQLite writer lock before checking the version. Malformed commands return 400, stale writes return 409 and rejected business rules return 422. A failure leaves the current revision intact.

[React](src/App.tsx) shares the TypeScript rules with the server. The connected UI checks for changes every five seconds while visible. The standalone browser demo uses local storage and cannot provide SQLite transaction guarantees.

### Another scenario

GET /api/bookings/screenings returns available seats and new sales for all three showtimes. GET /api/bookings/report summarizes the default evening performance. Add the optional show field to a reserve command.

```json
{
  "type": "reserve",
  "show": "16:30",
  "seats": [
    "A3",
    "B4"
  ]
}
```

### Lost responses and concurrent edits

The [browser client](src/workspace.ts) attaches an `Idempotency-Key` to a write. The server stores a fingerprint of the parsed payload and its committed version in the same transaction as the state. If the HTTP response disappears, the client retries once with the original key and payload. A replay returns the **latest** state plus `Idempotency-Replayed: true` and the original `Committed-Version`. Reusing a key with a different command returns 409. A rejected operation consumes no key.

For a manual check, send the first POST twice with the same version and `Idempotency-Key: test-run-001`. Inspect `GET /api/bookings/history` and verify that the command appears once. When sending a new edit, use a fresh key and the latest version.

## Verification

Run `npm run test:smoke` for the CI workload. The [benchmark guide](docs/LOAD.md) gives the exact commands, measured latencies and limits for the full and multi-account workloads.

```sh
npm test
npm run build
npx playwright-core install chromium
npm run test:browser
```

The tests exercise the domain rules, competing updates, rollback and reopening a file-backed database. The browser check starts a temporary server and exercises the built UI at 1360 and 390 pixels. The connected check deliberately drops a successful POST response and verifies a single replay. The demo check corrupts one storage entry, reloads, then verifies that recovery preserves unrelated browser data.

Run `npm run demo` to produce `demo-dist/` independently of the connected build in `dist/`. Set `TEST_DEMO=1` when running `npm run test:browser` against the standalone build. Use `npm run dev:demo` for development. On browsers with the Web Locks API, tabs serialize local writes. Other browsers rely on a best-effort revision check.

## Standalone scope

This local workspace uses synthetic data. Each revision stores a complete snapshot for recovery and inspection. Before a wider rollout, address backup and retention policies, recovery for lost passwords, TLS termination and the cost of growing snapshot history.
