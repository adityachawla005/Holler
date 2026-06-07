// Neo4j graph persistence layer
// Connects to NEO4J_URI env var (default: bolt://localhost:7687)
// NEO4J_USER / NEO4J_PASSWORD env vars
// Falls back gracefully (logs warning) if Neo4j is unreachable

import neo4j, { type Driver, type Session as Neo4jSession } from "neo4j-driver";
import type { GraphNode, GraphEdge } from "../types.js";

let driver: Driver | null = null;

function getDriver(): Driver | null {
  if (driver) return driver;

  const uri = process.env.NEO4J_URI ?? "bolt://localhost:7687";
  const user = process.env.NEO4J_USER ?? "neo4j";
  const password = process.env.NEO4J_PASSWORD ?? "password";

  if (!process.env.NEO4J_URI) {
    // NEO4J_URI not configured — silently skip Neo4j
    return null;
  }

  try {
    driver = neo4j.driver(uri, neo4j.auth.basic(user, password), {
      connectionTimeout: 3000,
      maxConnectionPoolSize: 10,
    });
    return driver;
  } catch (err) {
    console.warn("[neo4j] Failed to create driver:", err);
    return null;
  }
}

async function verifyConnectivity(): Promise<boolean> {
  const d = getDriver();
  if (!d) return false;
  try {
    await d.verifyConnectivity();
    return true;
  } catch (err) {
    console.warn("[neo4j] Unreachable — Neo4j persistence disabled:", err);
    driver = null;
    return false;
  }
}

let _connectivityVerified = false;

async function ensureConnected(): Promise<Driver | null> {
  if (_connectivityVerified && driver) return driver;
  const ok = await verifyConnectivity();
  if (ok) {
    _connectivityVerified = true;
    console.log("[neo4j] Connected");
    return driver;
  }
  return null;
}

/**
 * Persists the full session graph to Neo4j in a single transaction:
 * - Speaker nodes (MERGE by id)
 * - TimeWindow nodes (MERGE by id)
 * - INFLUENCES edges between speakers (with weight)
 * - SPOKE_IN edges from Speaker to TimeWindow (with energy)
 */
export async function persistSessionToNeo4j(
  sessionId: string,
  nodes: GraphNode[],
  edges: GraphEdge[]
): Promise<void> {
  const d = await ensureConnected();
  if (!d) {
    console.log(
      `[neo4j] Skipping persist for session ${sessionId} — Neo4j not configured or unreachable`
    );
    return;
  }

  const session: Neo4jSession = d.session();
  try {
    await session.executeWrite(async (tx) => {
      // Upsert Speaker nodes
      const speakerNodes = nodes.filter((n) => n.type === "speaker");
      for (const node of speakerNodes) {
        await tx.run(
          `MERGE (s:Speaker {id: $id})
           SET s.sessionId = $sessionId,
               s.speakerId = $speakerId`,
          {
            id: node.id,
            sessionId,
            speakerId: node.speakerId ?? node.id,
          }
        );
      }

      // Upsert TimeWindow nodes
      const windowNodes = nodes.filter((n) => n.type === "timewindow");
      for (const node of windowNodes) {
        await tx.run(
          `MERGE (w:TimeWindow {id: $id})
           SET w.sessionId = $sessionId,
               w.windowMs = $windowMs`,
          {
            id: node.id,
            sessionId,
            windowMs: node.windowMs ?? 0,
          }
        );
      }

      // Create edges
      for (const edge of edges) {
        if (edge.type === "influence") {
          // INFLUENCES edge between two nodes (speaker→speaker or speaker→window)
          const sourceNode = nodes.find((n) => n.id === edge.source);
          const targetNode = nodes.find((n) => n.id === edge.target);

          if (sourceNode?.type === "speaker" && targetNode?.type === "speaker") {
            await tx.run(
              `MATCH (a:Speaker {id: $sourceId})
               MATCH (b:Speaker {id: $targetId})
               MERGE (a)-[r:INFLUENCES]->(b)
               SET r.weight = $weight, r.sessionId = $sessionId`,
              {
                sourceId: edge.source,
                targetId: edge.target,
                weight: edge.weight,
                sessionId,
              }
            );
          } else if (sourceNode?.type === "speaker" && targetNode?.type === "timewindow") {
            await tx.run(
              `MATCH (s:Speaker {id: $sourceId})
               MATCH (w:TimeWindow {id: $targetId})
               MERGE (s)-[r:SPOKE_IN]->(w)
               SET r.energy = $weight, r.sessionId = $sessionId`,
              {
                sourceId: edge.source,
                targetId: edge.target,
                weight: edge.weight,
                sessionId,
              }
            );
          }
        } else if (edge.type === "energy_flow" || edge.type === "engagement") {
          await tx.run(
            `MATCH (a {id: $sourceId})
             MATCH (b {id: $targetId})
             MERGE (a)-[r:ENERGY_FLOW]->(b)
             SET r.weight = $weight, r.type = $type, r.sessionId = $sessionId`,
            {
              sourceId: edge.source,
              targetId: edge.target,
              weight: edge.weight,
              type: edge.type,
              sessionId,
            }
          );
        }
      }
    });

    console.log(
      `[neo4j] Persisted session ${sessionId}: ${nodes.length} nodes, ${edges.length} edges`
    );
  } catch (err) {
    console.error(`[neo4j] Failed to persist session ${sessionId}:`, err);
  } finally {
    await session.close();
  }
}

/**
 * Neo4j returns integers as objects with a `.low` property (neo4j.Integer).
 * This helper safely converts either form to a JS number.
 */
function neo4jIntToNumber(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === "number") return value;
  if (typeof value === "object" && "low" in (value as object)) {
    return (value as { low: number }).low;
  }
  return Number(value);
}

/**
 * Returns the full graph for a session from Neo4j.
 */
export async function getSessionGraph(
  sessionId: string
): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }> {
  const d = await ensureConnected();
  if (!d) return { nodes: [], edges: [] };

  const session: Neo4jSession = d.session();
  try {
    const result = await session.run(
      `MATCH (n {sessionId: $sessionId})
       OPTIONAL MATCH (n)-[r]->(m {sessionId: $sessionId})
       RETURN n, r, m`,
      { sessionId }
    );

    const nodesMap = new Map<string, GraphNode>();
    const edgesMap = new Map<string, GraphEdge>();

    for (const record of result.records) {
      const n = record.get("n");
      const r = record.get("r");
      const m = record.get("m");

      if (n) {
        const props = n.properties as Record<string, unknown>;
        const id = props.id as string;
        if (!nodesMap.has(id)) {
          const labels: string[] = n.labels ?? [];
          const type = labels.includes("Speaker") ? "speaker" : "timewindow";
          const node: GraphNode = {
            id,
            type,
            ...(type === "speaker" ? { speakerId: props.speakerId as string } : {}),
            ...(type === "timewindow"
              ? { windowMs: neo4jIntToNumber(props.windowMs) }
              : {}),
          };
          nodesMap.set(id, node);
        }
      }

      if (m) {
        const props = m.properties as Record<string, unknown>;
        const id = props.id as string;
        if (!nodesMap.has(id)) {
          const labels: string[] = m.labels ?? [];
          const type = labels.includes("Speaker") ? "speaker" : "timewindow";
          const node: GraphNode = {
            id,
            type,
            ...(type === "speaker" ? { speakerId: props.speakerId as string } : {}),
            ...(type === "timewindow"
              ? { windowMs: neo4jIntToNumber(props.windowMs) }
              : {}),
          };
          nodesMap.set(id, node);
        }
      }

      if (r && n && m) {
        const rProps = r.properties as Record<string, unknown>;
        const nProps = n.properties as Record<string, unknown>;
        const mProps = m.properties as Record<string, unknown>;
        const edgeKey = `${nProps.id as string}→${mProps.id as string}`;
        if (!edgesMap.has(edgeKey)) {
          const edgeType =
            r.type === "INFLUENCES"
              ? "influence"
              : r.type === "SPOKE_IN"
              ? "energy_flow"
              : "engagement";
          edgesMap.set(edgeKey, {
            source: nProps.id as string,
            target: mProps.id as string,
            weight: rProps.weight as number ?? rProps.energy as number ?? 1,
            type: edgeType,
          });
        }
      }
    }

    return {
      nodes: Array.from(nodesMap.values()),
      edges: Array.from(edgesMap.values()),
    };
  } catch (err) {
    console.error("[neo4j] getSessionGraph failed:", err);
    return { nodes: [], edges: [] };
  } finally {
    await session.close();
  }
}

/**
 * Returns speakers ordered by betweenness (most bridges between others first).
 * Uses a Cypher shortest-path approach to approximate betweenness ordering.
 */
export async function getInfluenceChain(sessionId: string): Promise<string[]> {
  const d = await ensureConnected();
  if (!d) return [];

  const session: Neo4jSession = d.session();
  try {
    // Count how many distinct pairs of speakers each speaker sits between
    const result = await session.run(
      `MATCH (a:Speaker {sessionId: $sessionId})-[:INFLUENCES|SPOKE_IN*1..3]-(b:Speaker {sessionId: $sessionId})
       WHERE a <> b
       WITH b, count(DISTINCT a) AS connections
       ORDER BY connections DESC
       RETURN b.speakerId AS speakerId, connections`,
      { sessionId }
    );

    return result.records.map((r) => r.get("speakerId") as string);
  } catch (err) {
    console.error("[neo4j] getInfluenceChain failed:", err);
    return [];
  } finally {
    await session.close();
  }
}
