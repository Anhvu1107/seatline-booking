import { installAccess } from "./access.ts";
import { createHash } from "node:crypto";
import { defaultShow, screenings, preSold, seats, price } from "./domain.ts";
import Fastify from "fastify";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { schema, initial, apply, report, type State } from "./domain.ts";

const request = z.strictObject({
  version: z.int().nonnegative(),
  action: schema,
});
const resource = "/api/bookings";

export function createApi(file = ":memory:") {
  const api = Fastify({ bodyLimit: 128 * 1024 });
  const db = new DatabaseSync(file);
  db.exec(`
 PRAGMA busy_timeout=3000;
 PRAGMA foreign_keys=ON;
 PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS bookings_history (
 version INTEGER PRIMARY KEY,
 operation TEXT NOT NULL,
 snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
 recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
 ) STRICT;
 CREATE TABLE IF NOT EXISTS bookings_receipts (
 request_key TEXT PRIMARY KEY,
 fingerprint TEXT NOT NULL,
 version INTEGER NOT NULL UNIQUE REFERENCES bookings_history(version)
 ) STRICT;`);
  db.prepare(
    "INSERT OR IGNORE INTO bookings_history VALUES(0,'seed',?,CURRENT_TIMESTAMP)",
  ).run(JSON.stringify(initial));
  const access = installAccess(api, db, resource);
  const latest = db.prepare(
    "SELECT version,snapshot FROM bookings_history ORDER BY version DESC LIMIT 1",
  );
  function read() {
    const row = latest.get()!;
    return {
      version: Number(row.version),
      state: JSON.parse(String(row.snapshot)) as State,
    };
  }
  // Materialized occupancy serves fast per-show counts and enforces a second
  // uniqueness check even when two processes open the same SQLite file.
  db.exec(`CREATE TABLE IF NOT EXISTS occupied_seats (
 show TEXT NOT NULL, seat TEXT NOT NULL, booking TEXT NOT NULL,
 price_usd INTEGER NOT NULL CHECK(price_usd>=0), PRIMARY KEY(show,seat)
 ) STRICT; CREATE INDEX IF NOT EXISTS occupancy_booking ON occupied_seats(booking);`);
  const occupy = db.prepare("INSERT INTO occupied_seats VALUES(?,?,?,?)");
  function indexOrder(order: State["orders"][number]) {
    for (const seat of order.seats)
      occupy.run(order.show ?? defaultShow, seat, order.id, price(seat));
  }
  // Old snapshots contain only the evening show. Rebuild from the latest committed revision.
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec("DELETE FROM occupied_seats");
    for (const show of screenings)
      for (const seat of preSold(show)) occupy.run(show, seat, "seed", 0);
    for (const order of read().state.orders) indexOrder(order);
    db.exec("COMMIT");
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
  }
  api.get(resource + "/screenings", async () =>
    db
      .prepare(
        `SELECT show,? - count(*) AS available,
 sum(price_usd) AS revenueUSD FROM occupied_seats GROUP BY show ORDER BY show`,
      )
      .all(seats.length),
  );
  api.addHook("onClose", async () => db.close());
  api.get(resource, async () => read());
  api.get(resource + "/report", async () => {
    const { version, state } = read();
    return { version, report: report(state) };
  });
  api.get(resource + "/history", async () =>
    db
      .prepare(
        "SELECT version,operation,recorded_at FROM bookings_history ORDER BY version DESC LIMIT 30",
      )
      .all(),
  );
  api.post(resource, async (req, reply) => {
    const parsed = request.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({ message: parsed.error.issues[0].message });
    const { version, action } = parsed.data;
    const key = req.headers["idempotency-key"];
    if (
      key !== undefined &&
      (typeof key !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(key))
    )
      return reply.code(400).send({ message: "Invalid idempotency key." });
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(parsed.data))
      .digest("hex");
    // Acquire the writer lock before reading. No I/O or await inside the transaction.
    db.exec("BEGIN IMMEDIATE");
    try {
      const actor = access.current(req);
      if (!actor || actor.role === "viewer")
        return reply.code(403).send({ message: "Write access required." });
      const receiptKey = actor.id + ":" + key;
      const current = read();
      // Look for a receipt before testing the revision so a retry still works after other writes.
      if (key) {
        const receipt = db
          .prepare(
            "SELECT fingerprint,version FROM bookings_receipts WHERE request_key=?",
          )
          .get(receiptKey);
        if (receipt) {
          if (receipt.fingerprint !== fingerprint) {
            reply.code(409);
            return { message: "This key belongs to a different command." };
          }
          reply
            .header("Idempotency-Replayed", "true")
            .header("Committed-Version", String(receipt.version));
          return current;
        }
      }
      if (current.version !== version) {
        reply.code(409);
        return {
          message: "Newer changes loaded. Check your selection and retry.",
        };
      }
      let state: State;
      try {
        state = apply(current.state, action, version + 1);
      } catch (err) {
        if (!(err instanceof RangeError)) throw err;
        reply.code(422);
        return { message: err.message };
      }
      db.prepare(
        "INSERT INTO bookings_history(version,operation,snapshot) VALUES (?,?,?)",
      ).run(version + 1, action.type, JSON.stringify(state));
      if (action.type === "cancel")
        db.prepare("DELETE FROM occupied_seats WHERE booking=?").run(action.id);
      else indexOrder(state.orders[0]);
      if (key)
        db.prepare("INSERT INTO bookings_receipts VALUES (?,?,?)").run(
          receiptKey,
          fingerprint,
          version + 1,
        );
      access.audit(actor.username, action.type, "v" + (version + 1));
      db.exec("COMMIT");
      reply.header("Committed-Version", String(version + 1));
      return { version: version + 1, state };
    } finally {
      if (db.isTransaction) db.exec("ROLLBACK");
    }
  });
  return Object.assign(api, { setupKey: access.setupKey });
}
