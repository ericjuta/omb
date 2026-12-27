// Answers model requests on 127.0.0.1 from a script and notes each request. Prints its port.
// Usage: bun server.ts <script.json> <log.jsonl>
import * as fs from "node:fs";
const [scriptFile, logFile] = process.argv.slice(2);
type Step = { status?: number; headers?: Record<string,string>; body?: string; events?: unknown[]; cut?: boolean; hang?: boolean; delayMs?: number; when?: string[] };
const script: Step[] = JSON.parse(fs.readFileSync(scriptFile, "utf8"));
let n = 0;
// Agents ask at the same time, so their steps say by a text which requests they are for: `when` has texts that the messages
// must hold, and with a leading `!` must not. Such a step is used once; the others are used in turn.
const plain = script.filter(s => !s.when);
const used = new Set<Step>();
function nextStep(messages: string): Step {
  const fits = (w: string) => (w.startsWith("!") ? !messages.includes(w.slice(1)) : messages.includes(w));
  const own = script.find(s => s.when && !used.has(s) && s.when.every(fits));
  if (own) { used.add(own); return own; }
  return plain[Math.min(n++, plain.length - 1)];
}
const srv = Bun.serve({ hostname: "127.0.0.1", port: 0, idleTimeout: 0, async fetch(req) {
  const url = new URL(req.url);
  const raw = Buffer.from(await req.arrayBuffer());
  const enc = req.headers.get("content-encoding");
  let text = raw.toString("utf8");
  if (enc === "zstd") text = Buffer.from(Bun.zstdDecompressSync(raw)).toString("utf8");
  else if (enc === "gzip") text = Buffer.from(Bun.gunzipSync(raw)).toString("utf8");
  const headers: Record<string,string> = {}; req.headers.forEach((v,k)=>{headers[k]=v});
  let body: unknown = text; try { body = JSON.parse(text) } catch {}
  fs.appendFileSync(logFile, JSON.stringify({ method: req.method, path: url.pathname + url.search, headers, body }) + "\n");
  if (!url.pathname.endsWith("/messages") && !url.pathname.endsWith("/responses") && !url.pathname.endsWith("/responses/compact")) return new Response("{}", { status: 404 });
  const step = nextStep(typeof body === "object" ? JSON.stringify((body as { messages?: unknown }).messages ?? body) : text);
  if (step.delayMs) await Bun.sleep(step.delayMs);
  if (step.body !== undefined) return new Response(step.body, { status: step.status ?? 200, headers: { "content-type": "application/json", ...step.headers } });
  const enc2 = new TextEncoder();
  return new Response(new ReadableStream({ async start(c) {
    for (const e of step.events ?? []) { const ev = e as {type:string}; c.enqueue(enc2.encode(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`)); await Bun.sleep(2); }
    if (step.hang) return;
    if (step.cut) { c.error(new Error("cut")); return; }
    c.close();
  } }), { headers: { "content-type": "text/event-stream", "request-id": "req_test", ...step.headers } });
} });
console.log(srv.port);
