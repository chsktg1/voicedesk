# voicedesk

A local, synthetic intake desk for order support. A caller can change their mind, interrupt a reference, or ask for a person. The system turns that conversation into a draft case, explains why it stopped, and requires a reviewer to file it. No audio, telephony, model endpoint, or CRM account is involved.


## Run

Use Node.js 20.10+ and npm. From the voicedesk directory:

```sh
npm ci
npm run build
npm test
npm start
```

Open [the local console](http://127.0.0.1:3000). Set PORT to use another port. The first install needs the npm registry or a populated cache. There are no runtime dependencies, environment secrets, or external service calls. Rebuild after TypeScript changes: tests execute compiled JS. Tests use disposable stores, not the console's data.

Startup seeds missing demo IDs without overwriting reviews. To start fresh, stop the server and rename data/cases.json to data/cases.backup.json. Run one process per data directory. Use only synthetic inputs, including edits.

## A two-minute demo

1. Open Mira Vale. Click **58% · T4** to see the uncertain reference. The 0.58 score triggers review before any confirmation; it is a rule weight, not measured accuracy.
2. Pretend a specialist verified VD-4209. Replace VD-4208, approve, then refresh. The case locks; its review shows the old and new values. The evidence and recommendation still describe the original intake.
3. Simulate **Corrected**. The readback uses the last reference. Compare **Repeated**, where the second correction ends automation, and **Dropped**, where a complete set of fields is not enough to count as confirmed.
4. Filter to **Escalated** for pending handoffs. Filing records a local review, not resolution, identity verification, a refund, or actual contact with another team. Unsaved edits are discarded on navigation.

## Architecture

```text
caller fixtures -> Transcriber.turns() -> intake state + agent prompts
                                            |         ^
                                            v         |
                                    Interpreter -> slot updates
                                            |
                                    ordered policy
                                            |
                               draft Case + original evidence
                                            |
plain TS console <-> Node HTTP API <-> single-writer JSON store
                                            |
                                  versioned file + audit
```

- **src/model.ts** defines the Case contract and async boundaries. **src/simulator.ts** streams caller turns, not canned case outputs. The ellipsis marker represents an interrupted utterance.
- **src/intake.ts** maintains the transcript and calls an interpreter over history. The current implementation reads only the latest caller text. It recognizes a narrow vocabulary, title-case two-word names, VD- plus four digits, and a small item dictionary. It never extracts from agent readbacks.
- **Slot filling:** collect caller, intent and order, plus item for returns. A missing value has turn 0 and score 0, not a low-confidence observation. Each observed slot stores a one-based evidence turn, score and confirmation flag. The last reference wins within a turn. Extra references and replacements of existing values count as corrections. Only an affirmative response immediately following a readback confirms the case. Confirmation does not inflate scores.
- **Routing:** the first matching rule wins. Explicit human request precedes sensitive payment dispute, then two or more corrections, recognized unsupported intent, then observed scores strictly below 0.75. Unrecognized openers without identity, order or intent go to general support. Exhausted scripts become incomplete or unconfirmed. Every outcome records a code, reason (null for completion) and recommended next step. Both completed and escalated cases start pending.
- **src/store.ts** checks call ID before processing and again after asynchronous intake. The final check and write are synchronous. A flushed temporary file replaces the snapshot by rename before memory changes. First commit wins even if a later valid scenario differs. Approval requires the current version and pending state. Changes and filing timestamp are stored together; the original decision and transcript are not recomputed. Escalated records can be filed with missing slots so reviewers need not invent facts.
- **src/http.ts**, **src/server.ts**, **src/app.ts** and **public/** serve the API and browser UI from the same loopback origin. The UI has no independent persistence.

## API walkthrough

Run against a fresh local store. The last command files the example. Replaying the simulation returns the same case; re-filing returns HTTP 409.

```sh
base=http://127.0.0.1:3000/api
curl "$base/scenarios"
curl "$base/cases"
curl -H 'Content-Type: application/json' -d '{"callId":"demo-1","scenario":"uncertain"}' "$base/simulate"
curl "$base/cases/demo-1"
curl -H 'Content-Type: application/json' -d '{"version":1,"fields":{"caller":"Mira Vale","intent":"Return","order":"VD-4209","item":"desk lamp"}}' "$base/cases/demo-1/file"
```

GET cases returns summaries. GET cases/:id and both POST routes return full records. IDs accept letters, digits, underscores and hyphens up to 64 characters. Submit all four review fields, using empty strings for unknowns. Errors use a JSON error property: 400 invalid input, 404 missing resource, 409 stale or filed, 413 over 8 KiB, 415 wrong media type.

## Failure modes and production gaps

| Failure | Demo behavior | What remains for production |
| --- | --- | --- |
| Partial speech or barge-in | Preserve the interrupted turn, skip extraction and re-prompt. | Real endpointing, echo handling, cancellation of audio playback, partial-to-final transcript reconciliation. |
| Ambiguous identifier | Keep the evidence, stop on uncertainty, require review. | Calibrate scores against labeled audio by field and language. A confident wrong transcript can still pass. |
| Correction loop | Replace stale values, read back the latest, hand off at two corrections. | Distinguish multiple valid orders from repairs and track reference spans. |
| Sensitive or unsupported request | Stop automation, record a reason and suggested route. | Verify identity, redact sensitive data, measure missed intents, integrate a staffed transfer queue. Regex can miss paraphrases or mishandle negation. |
| Disconnect before consent | Script exhaustion never implies confirmation. | Persist partial sessions with deadlines and resume tokens. A process crash mid-call loses uncommitted turns. |
| Duplicate delivery or stale editor | Call ID deduplication, version checks, immutable filed state through the API. | Transactional database uniqueness, conditional updates, authenticated reviewers and tamper-resistant audit logs. |
| CRM outage | Local filing makes no remote success claim. | Commit an outbox entry with approval; retry using the same external ID and reconcile failures. |

This is **not** an audio benchmark or a production deployment. No real ASR, TTS, phone numbers, recordings, LLM, or transfer occurs. Turns run immediately. There is no authentication, encryption at rest, retention policy, or multi-process lock. The snapshot rewrites the entire dataset and blocks the event loop briefly. Keep it local.

## Integration and interview notes

- **Where would ASR fit?** Implement Transcriber with a provider stream that emits finalized, ordered caller turns. Add a separate outbound speech sink and cancellation to the agent prompt path. The current prompt writer only appends text.
- **Why not let an LLM file cases?** Replace Interpreter with schema-validated structured output and reject invalid intents, ranges or unsupported evidence. Keep routing, verification and writes outside the model. The existing interface is a seam, not a working provider.
- **How would you measure quality?** Compare normalized field exact match, missed sensitive handoffs, unnecessary transfers and reviewer edits by scenario. Use held-out noisy conversations before making accuracy claims. The fixture tests are regressions against known scripts, not evidence of real-world performance.
- **What does idempotency guarantee?** One persisted case per ID in this process, not exactly-once inference or delivery. Concurrent simulations can both compute. A real CRM must also enforce its own external key.

