import type { AcousticFeatures, GraphNode, GraphEdge, GraphDiff } from "../types.js";
import { broadcastDiff, broadcastNote, broadcastKGraph } from "../ws/broadcast.js";
import { redisStore } from "./redis-store.js";
import { momGenerator } from "../insights/mom-generator.js";
import { kgraphBuilder } from "../insights/knowledge-graph-builder.js";

const WINDOW_MS = 5000; // 5s time windows as graph nodes
const FLUSH_INTERVAL_MS = 500; // batch flush every 500ms per session

class GraphEngine {
  private nodes = new Map<string, GraphNode>();
  private edges = new Map<string, GraphEdge>();

  // Per-session diff accumulator and flush timer
  private pendingDiffs = new Map<string, GraphDiff>();
  private flushTimers = new Map<string, ReturnType<typeof setInterval>>();

  private getOrCreatePendingDiff(sessionId: string, ts: number): GraphDiff {
    let diff = this.pendingDiffs.get(sessionId);
    if (!diff) {
      diff = {
        sessionId,
        ts,
        addedNodes: [],
        updatedNodes: [],
        addedEdges: [],
        updatedEdges: [],
      };
      this.pendingDiffs.set(sessionId, diff);
    }
    return diff;
  }

  private ensureFlushTimer(sessionId: string): void {
    if (this.flushTimers.has(sessionId)) return;

    const timer = setInterval(() => {
      const diff = this.pendingDiffs.get(sessionId);
      if (!diff) return;

      const isEmpty =
        diff.addedNodes.length === 0 &&
        diff.updatedNodes.length === 0 &&
        diff.addedEdges.length === 0 &&
        diff.updatedEdges.length === 0;
      if (isEmpty) return;

      // Store replay diff before broadcasting
      redisStore.storeReplayDiff(sessionId, diff).catch(() => {});
      broadcastDiff(sessionId, diff);

      // Reset accumulator with same sessionId
      this.pendingDiffs.set(sessionId, {
        sessionId,
        ts: Date.now(),
        addedNodes: [],
        updatedNodes: [],
        addedEdges: [],
        updatedEdges: [],
      });
    }, FLUSH_INTERVAL_MS);

    this.flushTimers.set(sessionId, timer);
  }

  ingest(features: AcousticFeatures): void {
    const { sessionId } = features;
    this.ensureFlushTimer(sessionId);

    const diff = this.getOrCreatePendingDiff(sessionId, features.timestamp);

    // Upsert speaker node
    const speakerNodeId = `speaker:${sessionId}:${features.speakerId}`;
    const existingSpeaker = this.nodes.get(speakerNodeId);
    const speakerNode: GraphNode = {
      id: speakerNodeId,
      type: "speaker",
      speakerId: features.speakerId,
      features,
    };
    if (existingSpeaker) {
      diff.updatedNodes.push(speakerNode);
    } else {
      diff.addedNodes.push(speakerNode);
    }
    this.nodes.set(speakerNodeId, speakerNode);
    redisStore.upsertNode(sessionId, speakerNode).catch(() => {});

    // Upsert time-window node
    const windowId = Math.floor(features.timestamp / WINDOW_MS) * WINDOW_MS;
    const windowNodeId = `window:${sessionId}:${windowId}`;
    if (!this.nodes.has(windowNodeId)) {
      const windowNode: GraphNode = {
        id: windowNodeId,
        type: "timewindow",
        windowMs: windowId,
      };
      diff.addedNodes.push(windowNode);
      this.nodes.set(windowNodeId, windowNode);
      redisStore.upsertNode(sessionId, windowNode).catch(() => {});
    }

    // Influence edge: speaker → window (weighted by energy)
    const influenceEdgeId = `${speakerNodeId}→${windowNodeId}`;
    const influenceEdge: GraphEdge = {
      source: speakerNodeId,
      target: windowNodeId,
      weight: features.energyLevel,
      type: "influence",
    };
    if (this.edges.has(influenceEdgeId)) {
      diff.updatedEdges.push(influenceEdge);
    } else {
      diff.addedEdges.push(influenceEdge);
    }
    this.edges.set(influenceEdgeId, influenceEdge);
    redisStore.upsertEdge(sessionId, influenceEdge).catch(() => {});

    // Mirroring edge between speakers if coefficient is significant
    if (features.mirroringCoeff > 0.15) {
      const mirrorEdgeId = `mirror:${sessionId}:${features.speakerId}`;
      const mirrorEdge: GraphEdge = {
        source: speakerNodeId,
        target: `speaker:${sessionId}:prev`, // resolved by broadcast consumer
        weight: features.mirroringCoeff,
        type: "influence",
      };
      diff.updatedEdges.push(mirrorEdge);
      this.edges.set(mirrorEdgeId, mirrorEdge);
      redisStore.upsertEdge(sessionId, mirrorEdge).catch(() => {});
    }

    // ── MoM + Knowledge Graph ─────────────────────────────────────────────
    const note = momGenerator.ingest(features);
    if (note) {
      broadcastNote(sessionId, note);
      kgraphBuilder.ingestNote(sessionId, note);
    }

    kgraphBuilder.ingestFeatures(sessionId, features);
    broadcastKGraph(sessionId, kgraphBuilder.getGraph(sessionId));
  }

  endSession(sessionId: string): void {
    // Flush any remaining diff immediately
    const diff = this.pendingDiffs.get(sessionId);
    if (diff) {
      const isEmpty =
        diff.addedNodes.length === 0 &&
        diff.updatedNodes.length === 0 &&
        diff.addedEdges.length === 0 &&
        diff.updatedEdges.length === 0;
      if (!isEmpty) {
        redisStore.storeReplayDiff(sessionId, diff).catch(() => {});
        broadcastDiff(sessionId, diff);
      }
      this.pendingDiffs.delete(sessionId);
    }

    // Clear the flush timer
    const timer = this.flushTimers.get(sessionId);
    if (timer) {
      clearInterval(timer);
      this.flushTimers.delete(sessionId);
    }
  }
}

export const graphEngine = new GraphEngine();
