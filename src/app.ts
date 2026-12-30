import { intents, keys, values, type Case, type Key } from "./model.js";
type Summary = Pick<
  Case,
  "callId" | "caller" | "intent" | "status" | "decision"
>;
const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const filter = el<HTMLSelectElement>("filter"),
  scenario = el<HTMLSelectElement>("scenario");
let queue: Summary[] = [],
  active = "",
  request = 0;
const escapeText = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
async function json<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(
    "/api/" + url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data as T;
}
async function run(fn: () => Promise<void>) {
  el("error").hidden = true;
  try {
    await fn();
  } catch (e) {
    el("error").textContent = String(e);
    el("error").hidden = false;
  }
}
function badge(c: Summary) {
  return c.status === "filed"
    ? '<span class="pill green">Filed</span>'
    : c.decision.reason
      ? '<span class="pill amber">Escalated</span>'
      : '<span class="pill">Pending</span>';
}
async function select(id: string) {
  const n = ++request;
  const visible = queue.filter(
    (c) =>
      filter.value === "all" ||
      filter.value === c.status ||
      (filter.value === "handoff" &&
        c.decision.reason &&
        c.status === "pending"),
  );
  active =
    visible.find((c) => c.callId === id)?.callId ?? visible[0]?.callId ?? "";
  el("list").innerHTML =
    visible
      .map(
        (c) =>
          `<button class="row" aria-pressed="${active === c.callId}" data-id="${c.callId}"><span><b>${escapeText(c.caller || "Unknown caller")}</b>${badge(c)}</span><small>${c.intent} · ${c.callId}</small></button>`,
      )
      .join("") || "<p>No matching calls.</p>";
  el("detail").textContent = active
    ? "Loading…"
    : "Select another filter or simulate a call.";
  if (!active) return;
  const c = await json<Case>("cases/" + active);
  if (n === request) render(c);
}
async function refresh(id = active) {
  queue = await json<Summary[]>("cases");
  await select(id);
}
const labels = {
  caller: "Caller",
  intent: "Intent",
  order: "Order reference",
  item: "Item",
};
function field(c: Case, k: Key) {
  const e = c.evidence[k],
    v = escapeText(values(c)[k]);
  const control =
    k === "intent"
      ? '<select name="intent">' +
        intents
          .map((i) => `<option ${v === i ? "selected" : ""}>${i}</option>`)
          .join("") +
        "</select>"
      : `<input name="${k}" value="${v}" maxlength="64" placeholder="Not captured">`;
  const changed = c.reviews.some((r) => r.changes.some((d) => d.field === k));
  return `<div class="field"><label for="f-${k}">${labels[k]}</label>${e.turn ? `<a href="#t${e.turn}" class="${e.confidence < 0.75 ? "amber" : "green"}" title="Original evidence, turn ${e.turn}">${changed ? "Original · " : ""}${Math.round(e.confidence * 100)}% · T${e.turn}</a>` : ""}${control.replace("name=", 'id="f-' + k + '" name=')}</div>`;
}
function render(c: Case) {
  const d = c.decision,
    locked = c.status === "filed";
  el("detail").innerHTML = `
 <div class="title"><div><small>${c.callId} · ${new Date(c.createdAt).toLocaleString()}</small><h2>${escapeText(c.caller || "Unknown caller")}</h2></div>${badge(c)}</div>
 <div class="columns"><article><h3>Transcript <small>${c.transcript.length} turns</small></h3>
 ${c.transcript.map((t, i) => `<div class="turn ${t.speaker}" id="t${i + 1}"><b>${t.speaker}</b> <small>T${i + 1} ${t.interrupted ? "· interrupted" : ""}</small><p>${escapeText(t.text)}</p></div>`).join("")}
 </article>
 <form id="review"><h3>Case fields</h3>
 <div class="note ${d.reason ? "warn" : ""}"><b>${d.reason ? "Handoff · " + d.code : "Caller confirmed"}</b><p>${escapeText(d.reason ?? "All required fields confirmed.")}</p></div>
 <fieldset ${locked ? "disabled" : ""}>${keys.map((k) => field(c, k)).join("")}</fieldset>
 <small>Scores link to original transcript turns.</small>
 <h4>Intake recommendation</h4><p>${escapeText(d.next)}</p>
 ${locked ? c.reviews.map((r) => `<div class="note"><b>Filed · ${new Date(r.at).toLocaleString()}</b>${r.changes.map((x) => `<p>${labels[x.field]}: ${escapeText(x.before || "Blank")} → ${escapeText(x.after || "Blank")}</p>`).join("") || "<p>Approved without changes.</p>"}</div>`).join("") : '<button class="primary">Approve &amp; file</button><small>Local only. Filing locks the case.</small>'}
 </form></div>`;
  const form = el<HTMLFormElement>("review");
  form.onsubmit = (event) => {
    event.preventDefault();
    if (locked) return;
    const fields = Object.fromEntries(new FormData(form));
    void run(async () => {
      await json("cases/" + c.callId + "/file", { version: c.version, fields });
      filter.value = "all";
      await refresh(c.callId);
    });
  };
}
el("list").onclick = (e) => {
  const id = (e.target as Element).closest("button")?.dataset.id;
  if (id) void run(() => select(id));
};
filter.onchange = () => run(() => select(active));
el("refresh").onclick = () => run(() => refresh());
el("simulate").onclick = () =>
  run(async () => {
    const row = await json<Case>("simulate", {
      scenario: scenario.value,
      callId: "SIM-" + crypto.randomUUID().slice(0, 12),
    });
    filter.value = "all";
    await refresh(row.callId);
  });
void run(async () => {
  for (const key of await json<string[]>("scenarios"))
    scenario.add(new Option(key[0]!.toUpperCase() + key.slice(1), key));
  await refresh();
});
