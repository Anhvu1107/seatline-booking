import { initHistory } from "./storage.ts";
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
  initHistory(db, "bookings");
  const insertSeed = db.prepare(
    `INSERT OR IGNORE INTO bookings_history(workspace,version,operation,snapshot) VALUES(?,0,'seed',?)`,
  );
  insertSeed.run(0, JSON.stringify(initial));
  const access = installAccess(api, db, resource, (workspace) => {
    insertSeed.run(workspace, JSON.stringify(initial));
    indexSeed(workspace);
  });
  const latest = db.prepare(
    "SELECT version,snapshot FROM bookings_history WHERE workspace=? ORDER BY version DESC LIMIT 1",
  );
  function read(workspace: number) {
    const row = latest.get(workspace)!;
    return {
      version: Number(row.version),
      state: JSON.parse(String(row.snapshot)) as State,
    };
  }
  // Occupancy is a derived index. Rebuild older databases only once.
  const columns = db.prepare("PRAGMA table_info(occupied_seats)").all();
  const needsIndex = !columns.some((c) => c.name === "workspace");
  db.exec("BEGIN IMMEDIATE");
  try {
    if (needsIndex) db.exec("DROP TABLE IF EXISTS occupied_seats");
    db.exec(`CREATE TABLE IF NOT EXISTS occupied_seats (
      workspace INTEGER NOT NULL, show TEXT NOT NULL, seat TEXT NOT NULL,
      booking TEXT NOT NULL, price_usd INTEGER NOT NULL CHECK(price_usd>=0),
      PRIMARY KEY(workspace,show,seat)) STRICT;
      CREATE INDEX IF NOT EXISTS occupancy_booking ON occupied_seats(workspace,booking);`);
    if (needsIndex) {
      for (const row of db
        .prepare("SELECT DISTINCT workspace FROM bookings_history")
        .all()) {
        const workspace = Number(row.workspace);
        indexSeed(workspace);
        for (const order of read(workspace).state.orders)
          indexOrder(workspace, order);
      }
    }
    db.exec("COMMIT");
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
  }
  function occupy(
    workspace: number,
    show: string,
    seat: string,
    booking: string,
    cost: number,
  ) {
    db.prepare("INSERT INTO occupied_seats VALUES(?,?,?,?,?)").run(
      workspace,
      show,
      seat,
      booking,
      cost,
    );
  }
  function indexSeed(workspace: number) {
    for (const show of screenings)
      for (const seat of preSold(show))
        occupy(workspace, show, seat, "seed", 0);
  }
  function indexOrder(workspace: number, order: State["orders"][number]) {
    for (const seat of order.seats)
      occupy(workspace, order.show ?? defaultShow, seat, order.id, price(seat));
  }
  api.get(resource + "/screenings", async (req) =>
    db
      .prepare(
        "SELECT show,? - count(*) AS available, sum(price_usd) AS revenueUSD FROM occupied_seats WHERE workspace=? GROUP BY show ORDER BY show",
      )
      .all(seats.length, access.workspace(req)),
  );
  api.addHook("onClose", async () => db.close());
  api.get(resource, async (req) => read(access.workspace(req)));
  api.get(resource + "/report", async (req) => {
    const { version, state } = read(access.workspace(req));
    return { version, report: report(state) };
  });
  api.get(resource + "/history", async (req) =>
    db
      .prepare(
        "SELECT version,operation,recorded_at FROM bookings_history WHERE workspace=? ORDER BY version DESC LIMIT 30",
      )
      .all(access.workspace(req)),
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
      const current = read(actor.workspace);
      // Look for a receipt before testing the revision so a retry still works after other writes.
      if (key) {
        const receipt = db
          .prepare(
            "SELECT fingerprint,version FROM bookings_receipts WHERE request_key=? AND workspace=?",
          )
          .get(receiptKey, actor.workspace);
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
        "INSERT INTO bookings_history(workspace,version,operation,snapshot) VALUES (?,?,?,?)",
      ).run(actor.workspace, version + 1, action.type, JSON.stringify(state));
      if (action.type === "cancel")
        db.prepare(
          "DELETE FROM occupied_seats WHERE workspace=? AND booking=?",
        ).run(actor.workspace, action.id);
      else indexOrder(actor.workspace, state.orders[0]);
      if (key)
        db.prepare("INSERT INTO bookings_receipts VALUES (?,?,?,?)").run(
          receiptKey,
          fingerprint,
          actor.workspace,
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
