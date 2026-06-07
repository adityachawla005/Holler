import { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import type { GraphDiff, GraphNode, GraphEdge, MeetingNote, KGraphNode, KGraphEdge } from "../types";

interface GraphState {
  nodes: Map<string, GraphNode>;
  edges: Map<string, GraphEdge>;
}

export interface PostMeetingPayload {
  insights: unknown;
  graph: {
    nodes: GraphNode[];
    edges: GraphEdge[];
  };
}

const MAX_NOTES = 50;

export function useGraphSocket(sessionId: string | null) {
  const socketRef = useRef<Socket | null>(null);
  const [graph, setGraph] = useState<GraphState>({ nodes: new Map(), edges: new Map() });
  const [connected, setConnected] = useState(false);
  const [postMeeting, setPostMeeting] = useState<PostMeetingPayload | null>(null);
  const [notes, setNotes] = useState<MeetingNote[]>([]);
  const [kgraph, setKgraph] = useState<{ nodes: KGraphNode[]; edges: KGraphEdge[] }>({
    nodes: [],
    edges: [],
  });

  useEffect(() => {
    if (!sessionId) return;

    const socket = io("", {
      transports: ["websocket"],
      query: { sessionId },
    });
    socketRef.current = socket;

    socket.on("connect", () => setConnected(true));
    socket.on("disconnect", () => setConnected(false));

    socket.on("graph:diff", (diff: GraphDiff) => {
      setGraph((prev) => {
        const nodes = new Map(prev.nodes);
        const edges = new Map(prev.edges);

        for (const node of diff.addedNodes) nodes.set(node.id, node);
        for (const node of diff.updatedNodes) {
          const existing = nodes.get(node.id);
          nodes.set(node.id, { ...existing, ...node });
        }
        for (const edge of diff.addedEdges) {
          const key = `${String(edge.source)}→${String(edge.target)}`;
          edges.set(key, edge);
        }
        for (const edge of diff.updatedEdges) {
          const key = `${String(edge.source)}→${String(edge.target)}`;
          edges.set(key, edge);
        }

        return { nodes, edges };
      });
    });

    // Meeting notes (MoM)
    socket.on("mom:note", (note: MeetingNote) => {
      setNotes((prev) => {
        const next = [...prev, note];
        return next.length > MAX_NOTES ? next.slice(next.length - MAX_NOTES) : next;
      });
    });

    // Knowledge graph updates
    socket.on("kgraph:update", (graph: { nodes: KGraphNode[]; edges: KGraphEdge[] }) => {
      setKgraph(graph);
    });

    // Listen for meeting end — server broadcasts full graph + insights
    socket.on("meeting:ended", (payload: PostMeetingPayload) => {
      // Freeze the graph state with the final full graph from payload
      if (payload.graph?.nodes && payload.graph?.edges) {
        const finalNodes = new Map<string, GraphNode>();
        const finalEdges = new Map<string, GraphEdge>();

        for (const node of payload.graph.nodes) {
          finalNodes.set(node.id, node);
        }
        for (const edge of payload.graph.edges) {
          const key = `${String(edge.source)}→${String(edge.target)}`;
          finalEdges.set(key, edge);
        }
        setGraph({ nodes: finalNodes, edges: finalEdges });
      }

      setPostMeeting(payload);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [sessionId]);

  return { graph, connected, postMeeting, notes, kgraph };
}
