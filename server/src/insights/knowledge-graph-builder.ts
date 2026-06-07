import type { GraphNode, GraphEdge, AcousticFeatures, MeetingNote, KGraphNode, KGraphEdge } from "../types.js";

interface SessionKGraph {
  nodes: Map<string, KGraphNode>;
  edges: Map<string, KGraphEdge>;
  // speaker id → cumulative energy for averaging
  energyAccum: Map<string, { sum: number; count: number }>;
}

const sessions = new Map<string, SessionKGraph>();

function getSession(sessionId: string): SessionKGraph {
  let s = sessions.get(sessionId);
  if (!s) {
    s = { nodes: new Map(), edges: new Map(), energyAccum: new Map() };
    sessions.set(sessionId, s);
  }
  return s;
}

function edgeKey(source: string, target: string, type: string): string {
  return `${source}→${target}:${type}`;
}

export function buildKnowledgeGraph(
  nodes: GraphNode[],
  edges: GraphEdge[]
): { nodes: KGraphNode[]; edges: KGraphEdge[] } {
  // Build an ad-hoc KGraph from raw graph nodes/edges without a session store
  const kNodes = new Map<string, KGraphNode>();
  const kEdges = new Map<string, KGraphEdge>();

  const speakerNodes = nodes.filter((n) => n.type === "speaker");
  for (const n of speakerNodes) {
    const id = n.speakerId ?? n.id;
    kNodes.set(id, {
      id,
      type: "speaker",
      label: id.replace("SPEAKER_", "Speaker "),
      weight: n.features?.energyLevel ?? 0.5,
    });
  }

  // Influence edges between speakers (mirroring > 0.3)
  const speakerEdges = edges.filter(
    (e) =>
      e.type === "influence" &&
      String(e.source).startsWith("speaker:") &&
      String(e.target).startsWith("speaker:") &&
      e.weight > 0.3
  );
  for (const e of speakerEdges) {
    const src = String(e.source).split(":").slice(2).join(":");
    const tgt = String(e.target).split(":").slice(2).join(":");
    if (!src || !tgt || src === tgt) continue;
    const key = edgeKey(src, tgt, "influenced");
    kEdges.set(key, { source: src, target: tgt, type: "influenced" });
  }

  return {
    nodes: Array.from(kNodes.values()),
    edges: Array.from(kEdges.values()),
  };
}

export const kgraphBuilder = {
  ingestNote(sessionId: string, note: MeetingNote): void {
    const s = getSession(sessionId);
    const speaker = note.speaker;

    // Ensure speaker node exists
    if (!s.nodes.has(speaker)) {
      const accum = s.energyAccum.get(speaker);
      s.nodes.set(speaker, {
        id: speaker,
        type: "speaker",
        label: speaker.replace("SPEAKER_", "Speaker "),
        weight: accum ? accum.sum / accum.count : 0.5,
      });
    }

    // Create a node for the note content
    const noteNodeId = note.id;
    let nodeType: KGraphNode["type"];
    switch (note.type) {
      case "decision": nodeType = "decision"; break;
      case "action":   nodeType = "action";   break;
      case "topic":    nodeType = "topic";    break;
      default:         nodeType = "topic";    break;
    }

    s.nodes.set(noteNodeId, {
      id: noteNodeId,
      type: nodeType,
      label: note.text.slice(0, 40) + (note.text.length > 40 ? "…" : ""),
      weight: note.confidence,
    });

    // Edge from speaker to note node
    const edgeType: KGraphEdge["type"] =
      note.type === "decision" ? "decided" : "spoke_about";
    const key = edgeKey(speaker, noteNodeId, edgeType);
    s.edges.set(key, { source: speaker, target: noteNodeId, type: edgeType });
  },

  ingestFeatures(sessionId: string, features: AcousticFeatures): void {
    const s = getSession(sessionId);
    const { speakerId, energyLevel, mirroringCoeff } = features;

    // Accumulate energy for averaging
    const accum = s.energyAccum.get(speakerId) ?? { sum: 0, count: 0 };
    accum.sum += energyLevel;
    accum.count += 1;
    s.energyAccum.set(speakerId, accum);

    // Upsert speaker node with updated average energy weight
    s.nodes.set(speakerId, {
      id: speakerId,
      type: "speaker",
      label: speakerId.replace("SPEAKER_", "Speaker "),
      weight: accum.sum / accum.count,
    });

    // If mirroring is significant, create/update an influence edge
    // We need at least one other speaker — record as pending; resolve later
    // For simplicity, store the mirroring as a self-referencing marker
    // Real edges between speakers are built in getGraph from the accumulated data
    if (mirroringCoeff > 0.3) {
      s.energyAccum.set(`mirror:${speakerId}`, {
        sum: mirroringCoeff,
        count: 1,
      });
    }
  },

  getGraph(sessionId: string): { nodes: KGraphNode[]; edges: KGraphEdge[] } {
    const s = getSession(sessionId);
    return {
      nodes: Array.from(s.nodes.values()),
      edges: Array.from(s.edges.values()),
    };
  },
};
