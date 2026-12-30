import { createServer, type IncomingMessage } from "node:http";
import { readFileSync } from "node:fs";
import { Problem, Store, object } from "./store.js";
import { scenarios } from "./simulator.js";
async function parse(req: IncomingMessage) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json")
    throw new Problem(415, "Send application/json.");
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) throw new Problem(413, "Body too large.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString()) as unknown;
  } catch {
    throw new Problem(400, "Invalid JSON.");
  }
}
const assets = new Map<string, [string, string]>([
  ["/", ["public/index.html", "text/html"]],
  ["/app.css", ["public/app.css", "text/css"]],
  ["/app.js", ["dist/src/app.js", "text/javascript"]],
  ["/model.js", ["dist/src/model.js", "text/javascript"]],
]);
export function api(store: Store) {
  return createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    const send = (data: unknown) => res.end(JSON.stringify(data));
    try {
      const path = req.url?.split("?")[0] ?? "";
      const match = path.match(/^\/api\/cases\/([\w-]+)(\/file)?$/);
      if (req.method === "GET") {
        const asset = assets.get(path);
        if (asset) {
          res.setHeader("Content-Type", asset[1] + "; charset=utf-8");
          res.end(readFileSync(asset[0]));
          return;
        }
        if (path === "/api/scenarios") return void send(Object.keys(scenarios));
        if (path === "/api/cases")
          return void send(
            store
              .list()
              .map(
                ({ callId, caller, intent, status, decision, createdAt }) => ({
                  callId,
                  caller,
                  intent,
                  status,
                  decision,
                  createdAt,
                }),
              ),
          );
        if (match && !match[2]) return void send(store.get(match[1]!));
      }
      if (req.method === "POST") {
        if (path === "/api/simulate") {
          const { callId, scenario } = object(await parse(req));
          if (typeof callId !== "string" || typeof scenario !== "string")
            throw new Problem(400, "Provide callId and scenario.");
          return void send(await store.simulate(callId, scenario));
        }
        if (match?.[2])
          return void send(store.fileCase(match[1]!, await parse(req)));
      }
      throw new Problem(404, "Not found.");
    } catch (err) {
      res.statusCode = err instanceof Problem ? err.status : 500;
      if (res.statusCode === 500) console.error(err);
      send({
        error:
          err instanceof Problem
            ? err.message
            : "Local storage or processing error.",
      });
    }
  });
}
