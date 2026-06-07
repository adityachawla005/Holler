/**
 * End-to-end pipeline test — no browser, no GPU needed.
 *
 * 1. Creates a session via REST
 * 2. Opens a WebSocket to the audio ingestion endpoint
 * 3. Streams fake 16kHz PCM chunks for N seconds
 * 4. Prints graph diffs received on Socket.io
 *
 * Run: npx tsx scripts/test-stream.ts [duration=20]
 */

import WebSocket from "ws";
import { io } from "socket.io-client";

const SERVER = "http://localhost:3001";
const SOCKET_SERVER = "http://localhost:3002";
const DURATION_S = parseInt(process.argv[2] ?? "20", 10);
const SAMPLE_RATE = 16_000;
const CHUNK_MS = 200;
const CHUNK_FRAMES = (SAMPLE_RATE * CHUNK_MS) / 1000; // 3200 samples

async function main() {
// ── 1. Create session ────────────────────────────────────────────────────────

console.log(`\n[test] Creating session...`);
const sessionRes = await fetch(`${SERVER}/sessions`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ meetingCode: "test-meet-ing" }),
});
const session = (await sessionRes.json()) as {
  sessionId: string;
  wsUrl: string;
};
console.log(`[test] Session: ${session.sessionId}`);
console.log(`[test] WS:      ${session.wsUrl}`);

// ── 2. Subscribe to Socket.io graph diffs ────────────────────────────────────

const dashSocket = io(SOCKET_SERVER, {
  transports: ["websocket"],
  query: { sessionId: session.sessionId },
});
dashSocket.on("connect", () => console.log("[test] Dashboard socket connected"));
dashSocket.on("graph:diff", (diff: unknown) => {
  const d = diff as { addedNodes: unknown[]; updatedNodes: unknown[]; addedEdges: unknown[] };
  console.log(
    `[graph] +nodes=${d.addedNodes.length} ~nodes=${d.updatedNodes.length} +edges=${d.addedEdges.length}`
  );
});

// ── 3. Open audio WebSocket ───────────────────────────────────────────────────

const ws = new WebSocket(session.wsUrl);
await new Promise<void>((resolve, reject) => {
  ws.on("open", resolve);
  ws.on("error", reject);
});
console.log(`[test] Audio WS open`);

// Send session handshake (first text frame)
ws.send(JSON.stringify({ sessionId: session.sessionId, type: "session_start" }));

// ── 4. Stream fake PCM chunks ─────────────────────────────────────────────────

function makePcmChunk(seq: number): Buffer {
  // Sine wave at 440 Hz — recognisable as audio, non-trivial for wav2vec
  const pcm = new Int16Array(CHUNK_FRAMES);
  const tOffset = seq * CHUNK_FRAMES;
  for (let i = 0; i < CHUNK_FRAMES; i++) {
    const t = (tOffset + i) / SAMPLE_RATE;
    pcm[i] = Math.round(Math.sin(2 * Math.PI * 440 * t) * 8000);
  }

  const header = Buffer.alloc(8);
  header.writeUInt32LE(seq, 0);
  header.writeUInt32LE(Date.now() & 0xffffffff, 4);
  return Buffer.concat([header, Buffer.from(pcm.buffer)]);
}

let seq = 0;
const totalChunks = (DURATION_S * 1000) / CHUNK_MS;
console.log(`\n[test] Streaming ${DURATION_S}s of audio (${totalChunks} chunks)...\n`);

const interval = setInterval(() => {
  if (seq >= totalChunks) {
    clearInterval(interval);
    console.log("\n[test] Stream complete. Waiting 3s for final diffs...");
    setTimeout(() => {
      ws.close();
      dashSocket.disconnect();
      console.log("[test] Done.");
      process.exit(0);
    }, 3000);
    return;
  }
  ws.send(makePcmChunk(seq++));
}, CHUNK_MS);

} // end main

main().catch((e) => { console.error(e); process.exit(1); });
