import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { readJson, writeJson } from "../translator-stt/run.mjs";
import { verifiedAudio } from "./run.mjs";

export function reviewManifest(directory, report, cases) {
  const existing = readJson(directory, "review-private.json");
  const entries = report.rows.filter((row) => row.status === "completed");
  const version = entries.map((row) => row.key + ":" + row.audioHash).join(",");
  if (existing?.version === version) return existing;
  if (existing) throw new Error("review_already_opened_for_different_results");
  const slots = entries.map((row) => ({ slot: randomUUID(), key: row.key, id: row.id }));
  slots.sort((a,b) => a.slot.localeCompare(b.slot));
  const review = { version, public: { runId: report.runId, clips: slots.map(({ id, slot }) => {
    const item = cases.find((c) => c.id === id);
    return { slot, text: item.text, language: item.language };
  }) }, slots };
  writeJson(directory, "review-private.json", review);
  return review;
}

export function makeReviewServer(directory, report, cases) {
  const review = reviewManifest(directory, report, cases);
  const html = readFileSync(new URL("./review.html", import.meta.url));
  const script = readFileSync(new URL("./review-ui.mjs", import.meta.url));
  const assets = new Map([
    ["/", ["text/html; charset=utf-8", () => html]],
    ["/review-ui.mjs", ["text/javascript; charset=utf-8", () => script]],
    ["/manifest.json", ["application/json", () => JSON.stringify(review.public)]],
  ]);
  for (const { slot, key } of review.slots) {
    const row = report.rows.find((entry) => entry.key === key);
    assets.set(`/audio/${slot}.wav`, ["audio/wav", () => verifiedAudio(directory, row)]);
  }
  return createLocalReviewServer(assets);
}

export function createLocalReviewServer(assets) {
  return createServer((request, response) => {
    const localHost = `127.0.0.1:${request.socket.localPort}`;
    const asset = request.headers.host === localHost && ["GET","HEAD"].includes(request.method)
      ? assets.get(request.url) : null;
    if (!asset) { response.writeHead(404).end(); return; }
    try {
      const [type, read] = asset;
      const data = Buffer.from(read());
      const headers = { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'" };
      const range = type.startsWith("audio/") && request.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
      if (range) {
        const start = Number(range[1]), end = range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
        if (start >= data.length || end < start) {
          response.writeHead(416, { "Content-Range": `bytes */${data.length}` }).end();
          return;
        }
        response.writeHead(206, { ...headers, "Accept-Ranges": "bytes", "Content-Length": end-start+1,
          "Content-Range": `bytes ${start}-${end}/${data.length}` });
        response.end(request.method === "HEAD" ? undefined : data.subarray(start, end + 1));
      } else {
        response.writeHead(200, { ...headers, "Content-Length": data.length,
          ...(type.startsWith("audio/") ? { "Accept-Ranges": "bytes" } : {}) });
        response.end(request.method === "HEAD" ? undefined : data);
      }
    } catch { response.writeHead(500).end(); }
  });
}
