export const intents = [
  "Order tracking",
  "Return",
  "Payment dispute",
  "Other",
] as const;
export type Intent = (typeof intents)[number];
export const keys = ["caller", "intent", "order", "item"] as const;
export type Key = (typeof keys)[number];
export type Values = {
  caller: string;
  intent: Intent;
  order: string;
  item: string;
};
export type Turn = {
  speaker: "caller" | "agent";
  text: string;
  interrupted?: boolean;
};
export type Signal = { value: string; confidence: number };
export type Reading = {
  fields: Partial<Record<Key, Signal>>;
  human: boolean;
  affirmed: boolean;
  corrections: number;
};
export interface Interpreter {
  interpret(history: readonly Turn[]): Promise<Reading>;
}
export interface Transcriber {
  turns(): AsyncIterable<Turn>;
}
export type Evidence = { confidence: number; turn: number; confirmed: boolean };
export type Decision = {
  code:
    | "HUMAN"
    | "SENSITIVE"
    | "REPEATED"
    | "UNSUPPORTED"
    | "LOW"
    | "INCOMPLETE"
    | "UNCONFIRMED"
    | "COMPLETE";
  reason: string | null;
  next: string;
};
export type Revision = {
  at: string;
  changes: { field: Key; before: string; after: string }[];
};
export type Case = {
  callId: string;
  createdAt: string;
  caller: string;
  intent: Intent;
  entities: { order: string; item: string };
  evidence: Record<Key, Evidence>;
  transcript: Turn[];
  decision: Decision;
  corrections: number;
  status: "pending" | "filed";
  version: number;
  reviews: Revision[];
};
export function values(c: Case): Values {
  return { caller: c.caller, intent: c.intent, ...c.entities };
}
