import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { Store } from "../src/store.js";
import { api } from "../src/http.js";
import { values, type Case } from "../src/model.js";
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "voicedesk-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "cases.json");
  return { store: new Store(file), file };
}
test("Concurrent retries and restarts preserve one record", async (t) => {
  const { store, file } = fixture(t);
  const rows = await Promise.all(
    Array.from({ length: 12 }, () => store.simulate("same", "tracking")),
  );
  assert.equal(new Set(rows).size, 1);
  const reopened = new Store(file);
  assert.equal(reopened.list().length, 1);
  assert.deepEqual(await reopened.simulate("same", "return"), rows[0]);
});
test("Seed is repeatable; a filed case stays filed", async (t) => {
  const { store, file } = fixture(t);
  await store.seed();
  const row = store.get("VDK-2101");
  const filed = store.fileCase(row.callId, { version: 1, fields: values(row) });
  assert.deepEqual(filed.reviews[0]?.changes, []);
  const reopened = new Store(file);
  await reopened.seed();
  assert.equal(reopened.list().length, 10);
  assert.deepEqual(reopened.get(row.callId), filed);
});
test("HTTP: simulate, list, inspect, correct, persist and reject stale approval", async (t) => {
  const { store, file } = fixture(t);
  const server = api(store).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const base = "http://127.0.0.1:" + addr.port;
  const post = (path: string, data: unknown) =>
    fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  const path = "/api/cases/c1";
  assert.equal((await fetch(base + path)).status, 404);
  assert.equal(
    (await post("/api/simulate", { scenario: "unknown", callId: "c1" })).status,
    400,
  );
  const original = (await (
    await post("/api/simulate", { scenario: "uncertain", callId: "c1" })
  ).json()) as Case;
  assert.equal((await (await fetch(base + "/api/cases")).json()).length, 1);
  assert.deepEqual(await (await fetch(base + path)).json(), original);
  const fields = { ...values(original), order: "VD-4209" };
  const submit = (version: number) => post(path + "/file", { version, fields });
  assert.equal((await submit(0)).status, 409);
  assert.equal(
    (
      await post(path + "/file", {
        version: 1,
        fields: { ...fields, order: "bad" },
      })
    ).status,
    400,
  );
  const filed = (await (await submit(1)).json()) as Case;
  assert.equal(filed.status, "filed");
  assert.equal(filed.entities.order, "VD-4209");
  assert.deepEqual(filed.reviews[0]?.changes, [
    { field: "order", before: "VD-4208", after: "VD-4209" },
  ]);
  assert.deepEqual(filed.evidence, original.evidence);
  assert.deepEqual(filed.transcript, original.transcript);
  assert.deepEqual(filed.decision, original.decision);
  assert.equal((await submit(2)).status, 409);
  assert.deepEqual(new Store(file).get("c1"), filed);
});
