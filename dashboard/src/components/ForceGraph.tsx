import { useEffect, useRef } from "react";
import * as d3 from "d3";
import type { GraphNode, GraphEdge } from "../types";

interface Props {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

// Energy-state colors
function speakerColor(energyLevel: number): string {
  if (energyLevel > 0.6) return "#22c55e";   // active / dominant
  if (energyLevel >= 0.3) return "#60a5fa";  // engaged
  if (energyLevel >= 0.1) return "#f59e0b";  // hesitant
  return "#6b7280";                           // disengaged
}

const LEGEND_ITEMS = [
  { color: "#22c55e", label: "Active" },
  { color: "#60a5fa", label: "Engaged" },
  { color: "#f59e0b", label: "Hesitant" },
  { color: "#6b7280", label: "Disengaged" },
];

export function ForceGraph({ nodes, edges }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const simRef = useRef<d3.Simulation<GraphNode, GraphEdge> | null>(null);

  // Create simulation once on mount
  useEffect(() => {
    simRef.current = d3
      .forceSimulation<GraphNode>()
      .force("link", d3.forceLink<GraphNode, GraphEdge>().id((d) => d.id).distance(100))
      .force("charge", d3.forceManyBody().strength(-260))
      .force("center", d3.forceCenter(400, 240))
      .force("collision", d3.forceCollide(36));

    return () => {
      simRef.current?.stop();
      simRef.current = null;
    };
  }, []);

  // Update graph whenever nodes/edges change
  useEffect(() => {
    const sim = simRef.current;
    const el = svgRef.current;
    if (!sim || !el || nodes.length === 0) return;

    const svg = d3.select(el);

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const resolvedEdges: GraphEdge[] = edges
      .map((e) => ({
        ...e,
        source: nodeMap.get(String(e.source)) ?? String(e.source),
        target: nodeMap.get(String(e.target)) ?? String(e.target),
      }))
      .filter(
        (e) => typeof e.source === "object" && typeof e.target === "object"
      );

    const speakerNodes = nodes.filter((n) => n.type === "speaker");
    const timeNodes = nodes.filter((n) => n.type === "timewindow");

    // ── Edges ────────────────────────────────────────────────────────────────
    svg
      .selectAll<SVGLineElement, GraphEdge>("line.edge")
      .data(resolvedEdges, (d) => `${String(d.source)}→${String(d.target)}`)
      .join("line")
      .attr("class", "edge")
      .attr("stroke", (d) => {
        const w = d.weight;
        const alpha = 0.2 + w * 0.5;
        return `rgba(34,197,94,${alpha.toFixed(2)})`;
      })
      .attr("stroke-width", (d) => Math.max(1, d.weight * 3))
      .attr("marker-end", "url(#arrow)");

    // ── Time-window nodes (small dim dots) ───────────────────────────────────
    svg
      .selectAll<SVGCircleElement, GraphNode>("circle.timenode")
      .data(timeNodes, (d) => d.id)
      .join("circle")
      .attr("class", "timenode")
      .attr("r", 4)
      .attr("fill", "#2a3d2f")
      .attr("opacity", 0.5);

    // ── Speaker nodes ────────────────────────────────────────────────────────
    const speakerCircles = svg
      .selectAll<SVGCircleElement, GraphNode>("circle.speaker-node")
      .data(speakerNodes, (d) => d.id)
      .join(
        (enter) =>
          enter
            .append("circle")
            .attr("class", "speaker-node")
            .call(
              d3
                .drag<SVGCircleElement, GraphNode>()
                .on("start", (event, d) => {
                  if (!event.active) sim.alphaTarget(0.3).restart();
                  d.fx = d.x;
                  d.fy = d.y;
                })
                .on("drag", (event, d) => {
                  d.fx = event.x;
                  d.fy = event.y;
                })
                .on("end", (event, d) => {
                  if (!event.active) sim.alphaTarget(0);
                  d.fx = null;
                  d.fy = null;
                })
            )
      )
      .attr("r", (d) => {
        const energy = d.features?.energyLevel ?? 0.5;
        return 16 + energy * 16; // 16–32 range
      })
      .attr("fill", (d) => speakerColor(d.features?.energyLevel ?? 0.5))
      .attr("stroke", "rgba(255,255,255,0.15)")
      .attr("stroke-width", 1.5);

    // ── Speaker labels (always visible, below node) ──────────────────────────
    svg
      .selectAll<SVGTextElement, GraphNode>("text.speaker-label")
      .data(speakerNodes, (d) => d.id)
      .join("text")
      .attr("class", "speaker-label")
      .attr("text-anchor", "middle")
      .attr("font-size", 11)
      .attr("font-weight", "600")
      .attr("fill", "#f0fdf4")
      .attr("pointer-events", "none")
      .text((d) => d.speakerId?.replace("SPEAKER_", "S") ?? "");

    sim.nodes(nodes);
    (sim.force("link") as d3.ForceLink<GraphNode, GraphEdge>).links(resolvedEdges);
    sim.alpha(0.3).restart();

    sim.on("tick", () => {
      svg
        .selectAll<SVGLineElement, GraphEdge>("line.edge")
        .attr("x1", (d) => (d.source as GraphNode).x ?? 0)
        .attr("y1", (d) => (d.source as GraphNode).y ?? 0)
        .attr("x2", (d) => (d.target as GraphNode).x ?? 0)
        .attr("y2", (d) => (d.target as GraphNode).y ?? 0);

      svg
        .selectAll<SVGCircleElement, GraphNode>("circle.timenode")
        .attr("cx", (d) => d.x ?? 0)
        .attr("cy", (d) => d.y ?? 0);

      speakerCircles
        .attr("cx", (d) => d.x ?? 0)
        .attr("cy", (d) => d.y ?? 0);

      svg
        .selectAll<SVGTextElement, GraphNode>("text.speaker-label")
        .attr("x", (d) => d.x ?? 0)
        .attr("y", (d) => (d.y ?? 0) + (16 + (d.features?.energyLevel ?? 0.5) * 16) + 14);
    });
  }, [nodes, edges]);

  return (
    <svg
      ref={svgRef}
      style={{ width: "100%", height: 480, background: "#060d09", borderRadius: 12 }}
    >
      <defs>
        {/* Arrow marker for directed edges */}
        <marker
          id="arrow"
          viewBox="0 0 10 10"
          refX="10"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(34,197,94,0.5)" />
        </marker>
      </defs>

      {/* Title */}
      <text
        x={16}
        y={24}
        fontSize={12}
        fontWeight={600}
        fill="#7a9e87"
      >
        Influence Network
      </text>

      {/* Legend — top right */}
      {LEGEND_ITEMS.map((item, i) => (
        <g key={item.label} transform={`translate(${800 - 120}, ${16 + i * 20})`}>
          <circle r={5} cx={0} cy={0} fill={item.color} />
          <text x={10} y={4} fontSize={10} fill="#7a9e87">{item.label}</text>
        </g>
      ))}

      {/* Empty state */}
      {nodes.filter((n) => n.type === "speaker").length === 0 && (
        <text
          x="50%"
          y="50%"
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={13}
          fill="#4a6a55"
        >
          Knowledge graph builds as meeting progresses
        </text>
      )}
    </svg>
  );
}
