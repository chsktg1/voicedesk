import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import {
  intents,
  keys,
  values,
  type Case,
  type Values,
  type Revision,
} from "./model.js";
import { scenarios, scripted } from "./simulator.js";
import { intake } from "./intake.js";

export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Problem(400, "Expected a JSON object.");
  return value as Record<string, unknown>;
}
function validate(raw: unknown): Values {
  const input = object(raw);
  if (Object.keys(input).length !== keys.length)
    throw new Problem(400, "Submit all four fields.");
  const result: Values = { caller: "", order: "", item: "", intent: "Other" };
  for (const k of keys) {
    const s = input[k];
    if (typeof s !== "string" || s.length > 64)
      throw new Problem(400, "Invalid " + k);
    Object.assign(result, { [k]: s.trim() });
  }
  if (
    !intents.includes(result.intent) ||
    !/^([a-zA-Z '-]+)?$/.test(result.caller) ||
    !/^([a-zA-Z -]+)?$/.test(result.item) ||
    !/^(VD-\d{4})?$/.test(result.order)
  )
    throw new Problem(
      400,
      "Use synthetic names, text items and VD-0000 references only.",
    );
  return result;
}
export class Store {
  private records: Case[];
  constructor(private file: string) {
    mkdirSync(dirname(file), { recursive: true });
    this.records = existsSync(file)
      ? (JSON.parse(readFileSync(file, "utf8")) as Case[])
      : [];
  }
  private commit(rows: Case[]) {
    writeFileSync(this.file + ".tmp", JSON.stringify(rows, null, 2), {
      flush: true,
    });
    renameSync(this.file + ".tmp", this.file);
    this.records = rows;
  }
  list() {
    return this.records;
  }
  get(id: string) {
    const row = this.records.find((c) => c.callId === id);
    if (!row) throw new Problem(404, "Case not found.");
    return row;
  }
  async simulate(id: string, scenario: string) {
    if (
      !/^[a-zA-Z0-9_-]{1,64}$/.test(id) ||
      !Object.hasOwn(scenarios, scenario)
    )
      throw new Problem(400, "Invalid call ID or scenario.");
    const existing = this.records.find((c) => c.callId === id);
    if (existing) return existing;
    const row = await intake(
      id,
      scripted(scenarios[scenario as keyof typeof scenarios]),
    );
    // A second request may have committed while interpretation was in flight.
    const winner = this.records.find((c) => c.callId === id);
    if (winner) return winner;
    this.commit([row, ...this.records]);
    return row;
  }
  async seed() {
    const names = Object.keys(scenarios);
    for (const [index, name] of [...names.entries()].reverse())
      await this.simulate("VDK-" + (2101 + index), name);
  }
  fileCase(id: string, raw: unknown) {
    const row = this.get(id),
      body = object(raw);
    if (row.status === "filed" || row.version !== body.version)
      throw new Problem(409, "This case changed. Refresh before reviewing.");
    const after = validate(body.fields),
      before = values(row);
    if (
      !row.decision.reason &&
      (!after.caller ||
        !after.order ||
        (after.intent === "Return" && !after.item))
    )
      throw new Problem(400, "Complete all required fields.");
    const review: Revision = {
      at: new Date().toISOString(),
      changes: keys
        .filter((k) => before[k] !== after[k])
        .map((field) => ({
          field,
          before: before[field],
          after: after[field],
        })),
    };
    const updated: Case = {
      ...row,
      caller: after.caller,
      intent: after.intent,
      entities: { order: after.order, item: after.item },
      status: "filed",
      version: row.version + 1,
      reviews: [...row.reviews, review],
    };
    this.commit(this.records.map((c) => (c === row ? updated : c)));
    return updated;
  }
}
