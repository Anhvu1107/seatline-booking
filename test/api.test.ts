import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { signed } from "./client.ts";
import { initial, report, apply } from "../src/domain";
import { example, rejected } from "./fixtures";
const url = "/api/bookings";
test("bad payloads and failed business rules never advance history", async (t) => {
  const app = await signed();
  t.after(() => app.close());
  for (const [action, status] of [
    [{}, 400],
    [rejected, 422],
    [example, 200],
  ] as const) {
    const res = await app.inject({
      method: "POST",
      url,
      payload: { version: 0, action },
    });
    assert.equal(res.statusCode, status, res.body);
  }
  assert.equal((await app.inject(url + "/history")).json().length, 2);
});
test("two callers editing the same revision cannot both commit", async (t) => {
  const a = await signed();
  t.after(() => a.close());
  const send = () =>
    a.inject({ url, method: "POST", payload: { version: 0, action: example } });
  const replies = await Promise.all([send(), send()]);
  assert.deepEqual(replies.map((r) => r.statusCode).sort(), [200, 409]);
});
test("the accepted write survives reopening and agrees with the report", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "bookings-"));
  const path = join(dir, "test.db");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const first = await signed(path);
  const res = await first.inject({
    method: "POST",
    url,
    payload: { version: 0, action: example },
  });
  await first.close();
  assert.equal(res.statusCode, 200);
  const next = await signed(path);
  try {
    const expected = apply(initial, example, 1);
    assert.deepEqual((await next.inject(url)).json(), {
      version: 1,
      state: expected,
    });
    assert.deepEqual((await next.inject(url + "/report")).json(), {
      version: 1,
      report: report(expected),
    });
  } finally {
    await next.close();
  }
});

test("an acknowledged command can be replayed after reopen without a second write", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "bookings-receipt-"));
  const file = join(dir, "test.db");
  const key = { "idempotency-key": "client-retry-0001" };
  const options = {
    url,
    method: "POST" as const,
    headers: key,
    payload: { version: 0, action: example },
  };
  const api = await signed(file);
  try {
    assert.equal((await api.inject(options)).statusCode, 200);
  } finally {
    await api.close();
  }
  const again = await signed(file);
  t.after(async () => {
    await again.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const res = await again.inject(options);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers["idempotency-replayed"], "true");
  assert.equal(res.headers["committed-version"], "1");
  assert.equal(
    (
      await again.inject({
        ...options,
        payload: { version: 1, action: example },
      })
    ).statusCode,
    409,
  );
  assert.equal((await again.inject(url + "/history")).json().length, 2);
});
test("a rejected command never consumes its retry key", async (t) => {
  const a = await signed();
  t.after(() => a.close());
  const options = {
    url,
    method: "POST" as const,
    headers: { "idempotency-key": "rejected-0001" },
  };
  const bad = await a.inject({
    ...options,
    payload: { version: 0, action: rejected },
  });
  assert.equal(bad.statusCode, 422);
  assert.equal(
    (await a.inject({ ...options, payload: { version: 0, action: example } }))
      .statusCode,
    200,
  );
  assert.equal(
    (
      await a.inject({
        ...options,
        headers: { "idempotency-key": "x" },
        payload: { version: 1, action: example },
      })
    ).statusCode,
    400,
  );
});

test("independent connections share occupancy and cancellation releases only the right show", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "booking-connections-"));
  const path = join(dir, "cinema.db");
  const a = await signed(path),
    b = await signed(path);
  t.after(async () => {
    await a.close();
    await b.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const reserve = (app: typeof a, version: number, show: string) =>
    app.inject({
      method: "POST",
      url,
      payload: { version, action: { type: "reserve", show, seats: ["A3"] } },
    });
  assert.equal((await reserve(a, 0, "19:30")).statusCode, 200);
  assert.equal((await reserve(b, 0, "19:30")).statusCode, 409);
  assert.equal((await reserve(b, 1, "19:30")).statusCode, 422);
  assert.equal((await reserve(b, 1, "16:30")).statusCode, 200);
  await a.inject({
    method: "POST",
    url,
    payload: { version: 2, action: { type: "cancel", id: "SL-0001" } },
  });
  assert.deepEqual(
    (await b.inject(url + "/screenings"))
      .json()
      .map((r: { available: number }) => r.available),
    [63, 64, 64],
  );
});
