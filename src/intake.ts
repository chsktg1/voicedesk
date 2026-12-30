import {
  keys,
  type Key,
  type Turn,
  type Interpreter,
  type Reading,
  type Decision,
  type Transcriber,
  type Case,
  type Evidence,
  type Values,
} from "./model.js";

export const rules: Interpreter = {
  async interpret(history) {
    const t = history.at(-1)!.text;
    const fields: Reading["fields"] = {};
    const name = t.match(
      /(?:[Ii]'m|[Tt]his is|[Mm]y name is) ([A-Z][a-z]+ [A-Z][a-z]+)(?=[.,!?]|$)/,
    )?.[1];
    if (name) fields.caller = { value: name, confidence: 0.96 };
    const intent = /charged twice|fraud|unauthorized charge/i.test(t)
      ? "Payment dispute"
      : /\breturn\b/i.test(t)
        ? "Return"
        : /track|where is my order/i.test(t)
          ? "Order tracking"
          : /book a flight/i.test(t)
            ? "Other"
            : undefined;
    if (intent) fields.intent = { value: intent, confidence: 0.97 };
    const orders = t.toUpperCase().match(/\bVD-\d{4}\b/g) ?? [];
    if (orders.length)
      fields.order = {
        value: orders.at(-1)!,
        confidence: /think|maybe|not sure/i.test(t) ? 0.58 : 0.94,
      };
    const item = t.match(
      /\b(desk lamp|keyboard|headset|monitor|mouse)\b/i,
    )?.[1];
    if (item) fields.item = { value: item.toLowerCase(), confidence: 0.92 };
    return {
      fields,
      corrections: Math.max(0, orders.length - 1),
      human: /\b(human|representative|real person|live agent)\b/i.test(t),
      affirmed: /^(yes|correct|that's right)[.!]?(, that's right[.!]?)?$/i.test(
        t.trim(),
      ),
    };
  },
};
export const threshold = 0.75;
export function policy(
  v: Values,
  e: Record<Key, Evidence>,
  count: number,
  human: boolean,
): Decision | undefined {
  if (human)
    return {
      code: "HUMAN",
      reason: "Caller explicitly requested a human.",
      next: "Route to a support representative.",
    };
  if (v.intent === "Payment dispute" && e.intent.turn)
    return {
      code: "SENSITIVE",
      reason: "Sensitive intent: payment dispute.",
      next: "Route to billing for identity verification. Do not collect card details.",
    };
  if (count >= 2)
    return {
      code: "REPEATED",
      reason: count + " corrections reached the 2-correction limit.",
      next: "Ask a specialist to verify the corrected details.",
    };
  if (v.intent === "Other" && e.intent.turn) return unsupported();
  for (const k of keys)
    if (e[k].turn && e[k].confidence < threshold)
      return {
        code: "LOW",
        reason:
          k + " confidence " + e[k].confidence + " is below " + threshold + ".",
        next: "Verify the " + k + " with the caller before routing.",
      };
}
function unsupported(): Decision {
  return {
    code: "UNSUPPORTED",
    reason: "Request outside order tracking and returns.",
    next: "Route to general support for triage.",
  };
}
const prompts = {
  caller: "What is your first and last name?",
  intent: "Do you need tracking or a return?",
  order: "What is the order reference?",
  item: "Which item are you returning?",
};
export async function intake(
  callId: string,
  source: Transcriber,
  model: Interpreter = rules,
): Promise<Case> {
  const transcript: Turn[] = [];
  const say = (text: string) => transcript.push({ speaker: "agent", text });
  const v: Values = { caller: "", intent: "Other", order: "", item: "" };
  const empty = (): Evidence => ({ confidence: 0, turn: 0, confirmed: false });
  const evidence = {
    caller: empty(),
    intent: empty(),
    order: empty(),
    item: empty(),
  };
  let corrections = 0,
    confirming = false;
  function finish(decision: Decision): Case {
    return {
      callId,
      createdAt: new Date().toISOString(),
      caller: v.caller,
      intent: v.intent,
      entities: { order: v.order, item: v.item },
      evidence,
      transcript,
      decision,
      corrections,
      status: "pending",
      version: 1,
      reviews: [],
    };
  }
  function missing() {
    return keys.find(
      (k) => !evidence[k].turn && (k !== "item" || v.intent === "Return"),
    );
  }
  say("Welcome to Voicedesk. How can I help with your order?");
  for await (const turn of source.turns()) {
    if (turn.speaker !== "caller") throw Error("Expected a caller turn");
    transcript.push(turn);
    if (turn.interrupted) {
      say("I missed the end of that. Please repeat it.");
      confirming = false;
      continue;
    }
    const r = await model.interpret(transcript);
    corrections += r.corrections;
    for (const k of keys) {
      const field = r.fields[k];
      if (!field) continue;
      if (evidence[k].turn && v[k] !== field.value) corrections++;
      Object.assign(v, { [k]: field.value });
      evidence[k] = {
        turn: transcript.length,
        confidence: field.confidence,
        confirmed: false,
      };
    }
    const decision =
      policy(v, evidence, corrections, r.human) ??
      (transcript.length === 2 && !evidence.intent.turn && !v.caller && !v.order
        ? unsupported()
        : undefined);
    if (decision) {
      say("I’ll pass this to a human reviewer.");
      return finish(decision);
    }
    if (confirming && r.affirmed && !Object.keys(r.fields).length) {
      for (const k of keys) if (evidence[k].turn) evidence[k].confirmed = true;
      say("Thank you. Your request is ready for review.");
      return finish({
        code: "COMPLETE",
        reason: null,
        next:
          v.intent === "Return"
            ? "Check return eligibility before issuing a label."
            : "Check the shipment status and prepare an update.",
      });
    }
    const slot = missing();
    confirming = !slot;
    say(
      slot
        ? prompts[slot]
        : "Please confirm: " +
            [v.caller, v.intent, v.order, v.item].filter(Boolean).join(", ") +
            ". Is that right?",
    );
  }
  const slot = missing();
  return finish({
    code: slot ? "INCOMPLETE" : "UNCONFIRMED",
    reason: slot
      ? "Call ended before collecting " + slot + "."
      : "Call ended before confirmation.",
    next: "Have a representative confirm the missing details.",
  });
}
