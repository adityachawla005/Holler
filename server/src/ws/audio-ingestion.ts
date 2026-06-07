import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import type { AudioChunk } from "../types.js";
import { sessionStore } from "../sessions.js";
import { audioQueue } from "../audio/queue.js";

const HEADER_BYTES = 8; // seq (u32) + timestamp (u32)

export function registerAudioIngestion(app: FastifyInstance) {
  app.get("/ws/audio/:sessionId", { websocket: true }, (socket: WebSocket, req) => {
    const { sessionId } = req.params as { sessionId: string };
    const session = sessionStore.get(sessionId);

    if (!session) {
      socket.close(4404, "Session not found");
      return;
    }

    console.log(`[audio] Session ${sessionId} connected`);

    socket.on("message", (data: Buffer | ArrayBuffer | Buffer[]) => {
      const buf = Buffer.isBuffer(data)
        ? data
        : Array.isArray(data)
        ? Buffer.concat(data)
        : Buffer.from(data as ArrayBuffer);

      // First frame is a JSON session_start handshake
      if (buf[0] === 0x7b /* '{' */) {
        return; // skip JSON header frame
      }

      if (buf.byteLength <= HEADER_BYTES) return;

      const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      const seq = view.getUint32(0, true);
      const timestamp = view.getUint32(4, true);
      const pcm = buf.slice(HEADER_BYTES);

      const chunk: AudioChunk = { sessionId, seq, timestamp, pcm };
      audioQueue.push(chunk);
    });

    socket.on("close", () => {
      console.log(`[audio] Session ${sessionId} disconnected`);
    });

    socket.on("error", (err) => {
      console.error(`[audio] Session ${sessionId} error:`, err.message);
    });
  });
}
