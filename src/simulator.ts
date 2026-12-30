import type { Transcriber, Turn } from "./model.js";

// Only caller turns are fixtures. Prompts and readbacks come from the intake engine.
export const scenarios = {
  uncertain: [
    "I'm Mira Vale. I'd like to return a desk lamp.",
    "I think it's VD-4208, but I'm not sure.",
  ],
  interrupted: [
    "This is Theo Moss. Can you track my order?",
    "VD-71…",
    "Sorry, VD-7184.",
    "Yes, that's right.",
  ],
  corrected: [
    "I'm Nia Reed. I want to return my keyboard.",
    "VD-5721, no, I mean VD-5729.",
    "Correct.",
  ],
  dispute: ["My name is Eli West. I was charged twice for VD-6192."],
  human: [
    "I'm Ada Pine. Where is my order VD-4422?",
    "Actually, can I speak to a human?",
  ],
  repeated: [
    "This is Kai Lane. Track my order VD-1002.",
    "No, it's VD-1003.",
    "Wait, it's VD-1004.",
  ],
  unsupported: ["I'm Uma Lake. Can you book a flight for me?"],
  tracking: ["I'm Leon Birch. Where is my order VD-8234?", "Yes."],
  return: [
    "I'd like to return an item.",
    "My name is Iva Bloom.",
    "VD-3882.",
    "The headset.",
    "That's right.",
  ],
  dropped: ["I'm Sam Ash. Track my order VD-9051."],
} satisfies Record<string, string[]>;
export function scripted(lines: readonly string[]): Transcriber {
  return {
    async *turns() {
      for (const text of lines) {
        const turn: Turn = { speaker: "caller", text };
        if (text.endsWith("…")) turn.interrupted = true;
        yield turn;
      }
    },
  };
}
