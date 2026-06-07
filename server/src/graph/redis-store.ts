import { Redis } from "ioredis";
import type { GraphNode, GraphEdge, GraphDiff } from "../types.js";

interface InMemoryGraph {
  nodes: Map<string, GraphNode>;
  edges: Map<string, GraphEdge>;
}

class RedisGraphStore {
  private redis: Redis | null = null;
  private mem = new Map<string, InMemoryGraph>();

  constructor() {
    const url = process.env.REDIS_URL ?? "redis://localhost:6379";
    try {
      const client = new Redis(url, {
        lazyConnect: true,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        connectTimeout: 2000,
      });

      client.on("error", () => {
        // Silently fall back to in-memory — first error disables Redis
        if (this.redis) {
          console.warn("[redis-store] Redis unavailable — falling back to in-memory store");
          this.redis = null;
        }
      });

      client.connect().then(() => {
        this.redis = client;
        console.log("[redis-store] Connected to Redis");
      }).catch(() => {
        console.warn("[redis-store] Redis not available — using in-memory store");
      });
    } catch {
      console.warn("[redis-store] Redis init failed — using in-memory store");
    }
  }

  // ─── helpers ─────────────────────────────────────────────────────────────

  private getMemGraph(sessionId: string): InMemoryGraph {
    let g = this.mem.get(sessionId);
    if (!g) {
      g = { nodes: new Map(), edges: new Map() };
      this.mem.set(sessionId, g);
    }
    return g;
  }

  // ─── public API ──────────────────────────────────────────────────────────

  async upsertNode(sessionId: string, node: GraphNode): Promise<void> {
    if (this.redis) {
      try {
        await this.redis.hset(`graph:${sessionId}:nodes`, node.id, JSON.stringify(node));
        return;
      } catch {
        // fall through to in-memory
      }
    }
    this.getMemGraph(sessionId).nodes.set(node.id, node);
  }

  async upsertEdge(sessionId: string, edge: GraphEdge): Promise<void> {
    const key = `${String(edge.source)}→${String(edge.target)}`;
    if (this.redis) {
      try {
        await this.redis.hset(`graph:${sessionId}:edges`, key, JSON.stringify(edge));
        return;
      } catch {
        // fall through to in-memory
      }
    }
    this.getMemGraph(sessionId).edges.set(key, edge);
  }

  async getFullGraph(sessionId: string): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }> {
    if (this.redis) {
      try {
        const [rawNodes, rawEdges] = await Promise.all([
          this.redis.hvals(`graph:${sessionId}:nodes`),
          this.redis.hvals(`graph:${sessionId}:edges`),
        ]);
        return {
          nodes: rawNodes.map((v: string) => JSON.parse(v) as GraphNode),
          edges: rawEdges.map((v: string) => JSON.parse(v) as GraphEdge),
        };
      } catch {
        // fall through to in-memory
      }
    }
    const g = this.getMemGraph(sessionId);
    return {
      nodes: Array.from(g.nodes.values()),
      edges: Array.from(g.edges.values()),
    };
  }

  async storeReplayDiff(sessionId: string, diff: GraphDiff): Promise<void> {
    const listKey = `replay:${sessionId}`;
    if (this.redis) {
      try {
        await this.redis.lpush(listKey, JSON.stringify(diff));
        await this.redis.ltrim(listKey, 0, 499); // keep last 500
        return;
      } catch {
        // fall through to in-memory
      }
    }
    // In-memory replay list
    const g = this.getMemGraph(sessionId);
    if (!(g as unknown as { replayDiffs?: GraphDiff[] }).replayDiffs) {
      (g as unknown as { replayDiffs: GraphDiff[] }).replayDiffs = [];
    }
    const list = (g as unknown as { replayDiffs: GraphDiff[] }).replayDiffs;
    list.unshift(diff); // LPUSH semantics
    if (list.length > 500) list.length = 500; // LTRIM semantics
  }

  async getReplayDiffs(sessionId: string): Promise<GraphDiff[]> {
    const listKey = `replay:${sessionId}`;
    if (this.redis) {
      try {
        const raw = await this.redis.lrange(listKey, 0, -1);
        // Redis LPUSH stores newest-first; reverse to get chronological order
        return raw.reverse().map((v: string) => JSON.parse(v) as GraphDiff);
      } catch {
        // fall through to in-memory
      }
    }
    const g = this.getMemGraph(sessionId);
    const list = (g as unknown as { replayDiffs?: GraphDiff[] }).replayDiffs ?? [];
    // Same reversal for chronological order
    return [...list].reverse();
  }

  async clearSession(sessionId: string): Promise<void> {
    if (this.redis) {
      try {
        await Promise.all([
          this.redis.del(`graph:${sessionId}:nodes`),
          this.redis.del(`graph:${sessionId}:edges`),
          this.redis.del(`replay:${sessionId}`),
        ]);
      } catch {
        // ignore
      }
    }
    this.mem.delete(sessionId);
  }
}

export const redisStore = new RedisGraphStore();
