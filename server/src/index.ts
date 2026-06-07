import "dotenv/config";
import Fastify from "fastify";
import fastifyCors from "@fastify/cors";
import fastifyWebsocket from "@fastify/websocket";
import { sessionStore } from "./sessions.js";
import { registerAudioIngestion } from "./ws/audio-ingestion.js";
import "./ws/broadcast.js"; // starts Socket.io server on :3002 as a side effect
import { redisStore } from "./graph/redis-store.js";
import { graphEngine } from "./graph/engine.js";
import { persistSessionToNeo4j } from "./graph/neo4j-store.js";
import { r2Archive } from "./audio/r2-archive.js";
import { requireAuth } from "./auth/middleware.js";
import { broadcastSessionEnd } from "./ws/broadcast.js";
import {
  detectInfluencePeaks,
  detectEngagementCollapse,
  detectConsensusFormation,
  detectAbandonedTopics,
} from "./insights/detectors.js";

const app = Fastify({ logger: { level: "info" } });

await app.register(fastifyCors, {
  origin: process.env.DASHBOARD_ORIGIN ?? "http://localhost:5173",
  credentials: true,
});
await app.register(fastifyWebsocket);

// ── Health check ───────────────────────────────────────────────────────────────
app.get("/health", async (_req, reply) => {
  return reply.send({ ok: true, uptime: process.uptime() });
});

// ── Sessions ───────────────────────────────────────────────────────────────────
app.post(
  "/sessions",
  { preHandler: requireAuth },
  async (req, reply) => {
    const { meetingCode } = req.body as { meetingCode: string };
    if (!meetingCode) return reply.status(400).send({ error: "meetingCode required" });
    const session = sessionStore.create(meetingCode);
    return reply.status(201).send(session);
  }
);

app.get("/sessions/:sessionId", async (req, reply) => {
  const { sessionId } = req.params as { sessionId: string };
  const session = sessionStore.get(sessionId);
  if (!session) return reply.status(404).send({ error: "Not found" });
  return session;
});

app.post(
  "/sessions/:sessionId/end",
  { preHandler: requireAuth },
  async (req, reply) => {
    const { sessionId } = req.params as { sessionId: string };
    const session = sessionStore.get(sessionId);
    if (!session) return reply.status(404).send({ error: "Not found" });

    // Flush any pending batched diffs and stop the flush timer
    graphEngine.endSession(sessionId);

    // Load the full graph from store
    const { nodes, edges } = await redisStore.getFullGraph(sessionId);

    // Run all 4 insight detectors
    const influencePeak = detectInfluencePeaks(nodes);
    const engagementCollapse = detectEngagementCollapse(nodes);
    const consensusFormation = detectConsensusFormation(nodes);
    const abandonedTopics = detectAbandonedTopics(nodes);

    const insights = {
      influencePeak,
      engagementCollapse,
      consensusFormation,
      abandonedTopics,
    };

    const graph = { nodes, edges };

    // Persist to Neo4j (no-op if Neo4j not configured)
    persistSessionToNeo4j(sessionId, nodes, edges).catch((err) => {
      console.error("[index] Neo4j persist failed:", err);
    });

    // Flush audio archive to R2 (no-op if R2 not configured)
    r2Archive.flush(sessionId).catch((err) => {
      console.error("[index] R2 flush failed:", err);
    });

    // Broadcast meeting:ended to all participants
    broadcastSessionEnd(sessionId, { insights, graph });

    // Clean up session state
    await redisStore.clearSession(sessionId);
    sessionStore.delete(sessionId);

    return reply.send({
      sessionId,
      insights,
      graphSummary: {
        nodeCount: nodes.length,
        edgeCount: edges.length,
      },
    });
  }
);

registerAudioIngestion(app);

const PORT = Number(process.env.PORT ?? 3001);
await app.listen({ port: PORT, host: "0.0.0.0" });
console.log(`[holler] Fastify listening on :${PORT}`);
