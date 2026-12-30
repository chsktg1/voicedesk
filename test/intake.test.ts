import test from "node:test";
import assert from "node:assert/strict";
import { intake, policy } from "../src/intake.js";
import { values, type Decision, type Intent } from "../src/model.js";
import { scenarios, scripted } from "../src/simulator.js";

test("An uncertainty phrase is not an identity correction", async () => {
  const c = await intake(
    "x",
    scripted(["I'm Jo Finch. Track my order.", "I'm not sure."]),
  );
  assert.equal(c.caller, "Jo Finch");
  assert.equal(c.evidence.caller.turn, 2);
  assert.equal(c.corrections, 0);
  assert.equal(c.decision.code, "INCOMPLETE");
});

const expected: Record<
  keyof typeof scenarios,
  [string, Intent, string, string, Decision["code"], number]
> = {
  uncertain: ["Mira Vale", "Return", "VD-4208", "desk lamp", "LOW", 0],
  interrupted: ["Theo Moss", "Order tracking", "VD-7184", "", "COMPLETE", 0],
  corrected: ["Nia Reed", "Return", "VD-5729", "keyboard", "COMPLETE", 1],
  dispute: ["Eli West", "Payment dispute", "VD-6192", "", "SENSITIVE", 0],
  human: ["Ada Pine", "Order tracking", "VD-4422", "", "HUMAN", 0],
  repeated: ["Kai Lane", "Order tracking", "VD-1004", "", "REPEATED", 2],
  unsupported: ["Uma Lake", "Other", "", "", "UNSUPPORTED", 0],
  tracking: ["Leon Birch", "Order tracking", "VD-8234", "", "COMPLETE", 0],
  return: ["Iva Bloom", "Return", "VD-3882", "headset", "COMPLETE", 0],
  dropped: ["Sam Ash", "Order tracking", "VD-9051", "", "UNCONFIRMED", 0],
};
for (const key of Object.keys(expected) as (keyof typeof expected)[]) {
  test("Extract and route: " + key, async () => {
    const c = await intake(key, scripted(scenarios[key]));
    assert.deepEqual(
      [
        c.caller,
        c.intent,
        c.entities.order,
        c.entities.item,
        c.decision.code,
        c.corrections,
      ],
      expected[key],
    );
    assert.equal(c.status, "pending");
    assert.equal(c.decision.reason === null, c.decision.code === "COMPLETE");
    for (const e of Object.values(c.evidence)) {
      assert.ok(e.confidence >= 0 && e.confidence <= 1);
      if (e.turn) {
        assert.equal(c.transcript[e.turn - 1]?.speaker, "caller");
        assert.equal(e.confirmed, c.decision.code === "COMPLETE");
      }
    }
  });
}
test("Policy: exact score boundary, correction limit and priority", async () => {
  const c = await intake("a", scripted(scenarios.tracking));
  const v = values(c),
    e = c.evidence;
  e.order.confidence = 0.75;
  assert.equal(policy(v, e, 1, false), undefined);
  e.order.confidence = 0.749;
  assert.equal(
    policy(v, e, 1, false)?.reason,
    "order confidence 0.749 is below 0.75.",
  );
  assert.equal(policy(v, e, 2, false)?.code, "REPEATED");
  v.intent = "Payment dispute";
  assert.equal(policy(v, e, 2, false)?.code, "SENSITIVE");
  assert.equal(policy(v, e, 2, true)?.code, "HUMAN");
});
test("Re-prompt interruption and confirm only the final value", async () => {
  const a = await intake("a", scripted(scenarios.interrupted));
  assert.ok(a.transcript.some((t) => t.interrupted));
  assert.ok(a.transcript.some((t) => t.text.includes("repeat")));
  const b = await intake("b", scripted(scenarios.corrected));
  const prompt = b.transcript.find((t) => t.text.startsWith("Please confirm"))!;
  assert.match(prompt.text, /VD-5729/);
  assert.doesNotMatch(prompt.text, /VD-5721/);
});
test("Premature yes cannot confirm a missing slot", async () => {
  const c = await intake(
    "c",
    scripted(["I'm Leo Hill. Track my order.", "Yes."]),
  );
  assert.equal(c.decision.code, "INCOMPLETE");
  assert.match(c.decision.reason!, /order/);
});
test("A handoff stops consumption immediately", async () => {
  const c = await intake("c", scripted(["Give me a human.", "VD-1111"]));
  assert.equal(c.entities.order, "");
  assert.equal(c.decision.code, "HUMAN");
});
