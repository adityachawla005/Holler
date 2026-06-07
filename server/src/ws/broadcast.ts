import { createServer } from "http";
import { Server as SocketIOServer } from "socket.io";
import { Redis } from "ioredis";
import type { GraphDiff, MeetingNote, KGraphNode, KGraphEdge } from "../types.js";
import { redisStore } from "../graph/redis-store.js";

const httpServer = createServer();
const io = new SocketIOServer(httpServer, {
  cors: { origin: process.env.DASHBOARD_ORIGIN ?? "http://localhost:5173", credentials: true },
  transports: ["websocket", "polling"],
});

// ─── Redis pub/sub clients ────────────────────────────────────────────────────
// Redis pub/sub requires dedicated connections — one for publish, one for subscribe.
// If Redis is not available, fall back to direct Socket.io emit.

const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";

let redisPublisher: Redis | null = null;
let redisSubscriber: Redis | null = null;

function makeRedisClient(name: string): Redis | null {
  try {
    const client = new Redis(REDIS_URL, {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
    });

    client.on("error", () => {
      // Silence recurring errors after first disable
    });

    client.connect().catch(() => {
      console.warn(`[broadcast] Redis ${name} not available — using direct emit fallback`);
    });

    return client;
  } catch {
    console.warn(`[broadcast] Redis ${name} init failed`);
    return null;
  }
}

redisPublisher = makeRedisClient("publisher");
redisSubscriber = makeRedisClient("subscriber");

// Pattern-subscribe to all session diff channels
if (redisSubscriber) {
  redisSubscriber.on("ready", () => {
    redisSubscriber!.psubscribe("session:*:diffs", (err) => {
      if (err) {
        console.warn("[broadcast] psubscribe failed:", err.message);
      } else {
        console.log("[broadcast] Redis subscriber listening on session:*:diffs");
      }
    });
  });

  // On incoming pub/sub message, fan-out to the appropriate Socket.io room
  redisSubscriber.on("pmessage", (_pattern: string, channel: string, message: string) => {
    // channel format: session:<sessionId>:diffs
    const parts = channel.split(":");
    if (parts.length < 3) return;
    const sessionId = parts[1];
    try {
      const diff = JSON.parse(message) as GraphDiff;
      io.to(`session:${sessionId}`).emit("graph:diff", diff);
    } catch (err) {
      console.error("[broadcast] Failed to parse diff from Redis:", err);
    }
  });
}

// ─── Socket.io connection handling ───────────────────────────────────────────

io.on("connection", async (socket) => {
  const { sessionId } = socket.handshake.query as { sessionId?: string };

  if (sessionId) {
    socket.join(`session:${sessionId}`);

    // Replay historical diffs to the reconnecting client (read directly from Redis list)
    try {
      const diffs = await redisStore.getReplayDiffs(sessionId);
      for (const diff of diffs) {
        socket.emit("graph:diff", diff);
      }
    } catch (err) {
      console.error("[broadcast] Replay failed:", err);
    }
  }

  socket.on("join_session", async (sid: string) => {
    socket.join(`session:${sid}`);

    // Replay on manual join too
    try {
      const diffs = await redisStore.getReplayDiffs(sid);
      for (const diff of diffs) {
        socket.emit("graph:diff", diff);
      }
    } catch (err) {
      console.error("[broadcast] Replay (join_session) failed:", err);
    }
  });
});

const SOCKET_PORT = Number(process.env.SOCKET_PORT ?? 3002);
httpServer.listen(SOCKET_PORT, () => {
  console.log(`[holler] Socket.io listening on :${SOCKET_PORT}`);
});

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Publish a graph diff.
 * If Redis publisher is available: publish to session:<sessionId>:diffs channel
 * and let the subscriber fan-out to all Socket.io rooms (enables horizontal scaling).
 * Fallback: emit directly via Socket.io.
 */
export function broadcastDiff(sessionId: string, diff: GraphDiff): void {
  if (redisPublisher && redisPublisher.status === "ready") {
    redisPublisher
      .publish(`session:${sessionId}:diffs`, JSON.stringify(diff))
      .catch(() => {
        // Fallback to direct emit if publish fails
        io.to(`session:${sessionId}`).emit("graph:diff", diff);
      });
  } else {
    // Direct emit fallback when Redis is not available
    io.to(`session:${sessionId}`).emit("graph:diff", diff);
  }
}

/**
 * Broadcast meeting:ended event with full graph + insights to all
 * participants in the session room.
 */
export function broadcastSessionEnd(
  sessionId: string,
  payload: { insights: unknown; graph: unknown }
): void {
  io.to(`session:${sessionId}`).emit("meeting:ended", payload);
}

/**
 * Broadcast a new meeting note to all session participants.
 */
export function broadcastNote(sessionId: string, note: MeetingNote): void {
  io.to(`session:${sessionId}`).emit("mom:note", note);
}

/**
 * Broadcast an updated knowledge graph snapshot to all session participants.
 */
export function broadcastKGraph(
  sessionId: string,
  graph: { nodes: KGraphNode[]; edges: KGraphEdge[] }
): void {
  io.to(`session:${sessionId}`).emit("kgraph:update", graph);
}
