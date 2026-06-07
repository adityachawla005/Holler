import { useEffect, useRef, useState } from "react";
import * as d3 from "d3";
import type { KGraphNode, KGraphEdge } from "../types";

interface Props {
  nodes: KGraphNode[];
  edges: KGraphEdge[];
}

interface TooltipState {
  visible: boolean;
  x: number;
  y: number;
  node: KGraphNode | null;
}

// D3-compatible node type
interface SimNode extends KGraphNode {
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
}

interface SimEdge {
  source: string | SimNode;
  target: string | SimNode;
  type: KGraphEdge["type"];
  label?: string;
}

const NODE_COLORS: Record<KGraphNode["type"], string> = {
  speaker: "#22c55e",
  decision: "#f0fdf4",
  topic: "#60a5fa",
  action: "#f59e0b",
};

const LEGEND_ITEMS: { type: KGraphNode["type"]; label: string }[] = [
  { type: "speaker", label: "Speaker" },
  { type: "decision", label: "Decision" },
  { type: "topic", label: "Topic" },
  { type: "action", label: "Action Item" },
];

function getNodeRadius(node: KGraphNode): number {
  if (node.type === "speaker") return 18;
  if (node.type === "decision") return 10;
  if (node.type === "topic") return 12;
  return 10;
}

export function KnowledgeGraph({ nodes, edges }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const simRef = useRef<d3.Simulation<SimNode, SimEdge> | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState>({
    visible: false,
    x: 0,
    y: 0,
    node: null,
  });

  useEffect(() => {
    simRef.current = d3
      .forceSimulation<SimNode>()
      .force("link", d3.forceLink<SimNode, SimEdge>().id((d) => d.id).distance(80))
      .force("charge", d3.forceManyBody().strength(-200))
      .force("center", d3.forceCenter(500, 300))
      .force("collision", d3.forceCollide(28));

    return () => {
      simRef.current?.stop();
      simRef.current = null;
    };
  }, []);

  useEffect(() => {
    const sim = simRef.current;
    const el = svgRef.current;
    if (!sim || !el) return;

    if (nodes.length === 0) return;

    const svg = d3.select(el);
    const simNodes: SimNode[] = nodes.map((n) => ({ ...n }));
    const nodeMap = new Map(simNodes.map((n) => [n.id, n]));

    const simEdges: SimEdge[] = edges.map((e) => ({
      ...e,
      source: nodeMap.get(e.source) ?? e.source,
      target: nodeMap.get(e.target) ?? e.target,
    }));

    // ── Edges ────────────────────────────────────────────────────────────────
    svg
      .selectAll<SVGLineElement, SimEdge>("line.kg-edge")
      .data(simEdges, (d) => `${String(d.source)}→${String(d.target)}`)
      .join("line")
      .attr("class", "kg-edge")
      .attr("stroke", "rgba(255,255,255,0.15)")
      .attr("stroke-width", 1.5)
      .attr("marker-end", "url(#kg-arrow)");

    // ── Decision nodes (diamonds) ────────────────────────────────────────────
    const decisionNodes = simNodes.filter((n) => n.type === "decision");
    svg
      .selectAll<SVGRectElement, SimNode>("rect.kg-decision")
      .data(decisionNodes, (d) => d.id)
      .join("rect")
      .attr("class", "kg-decision")
      .attr("width", 14)
      .attr("height", 14)
      .attr("transform", (d) =>
        `translate(${(d.x ?? 0) - 7}, ${(d.y ?? 0) - 7}) rotate(45 7 7)`
      )
      .attr("fill", NODE_COLORS.decision)
      .attr("opacity", 0.9);

    // ── Topic nodes (rectangles) ─────────────────────────────────────────────
    const topicNodes = simNodes.filter((n) => n.type === "topic");
    svg
      .selectAll<SVGRectElement, SimNode>("rect.kg-topic")
      .data(topicNodes, (d) => d.id)
      .join("rect")
      .attr("class", "kg-topic")
      .attr("rx", 5)
      .attr("ry", 5)
      .attr("width", 80)
      .attr("height", 22)
      .attr("transform", (d) => `translate(${(d.x ?? 0) - 40}, ${(d.y ?? 0) - 11})`)
      .attr("fill", "rgba(96,165,250,0.15)")
      .attr("stroke", NODE_COLORS.topic)
      .attr("stroke-width", 1);

    svg
      .selectAll<SVGTextElement, SimNode>("text.kg-topic-label")
      .data(topicNodes, (d) => d.id)
      .join("text")
      .attr("class", "kg-topic-label")
      .attr("text-anchor", "middle")
      .attr("dominant-baseline", "middle")
      .attr("font-size", 9)
      .attr("fill", "#60a5fa")
      .attr("pointer-events", "none")
      .text((d) => d.label.slice(0, 12) + (d.label.length > 12 ? "…" : ""));

    // ── Action nodes (dashed circles) ────────────────────────────────────────
    const actionNodes = simNodes.filter((n) => n.type === "action");
    svg
      .selectAll<SVGCircleElement, SimNode>("circle.kg-action")
      .data(actionNodes, (d) => d.id)
      .join("circle")
      .attr("class", "kg-action")
      .attr("r", 10)
      .attr("fill", "rgba(245,158,11,0.12)")
      .attr("stroke", NODE_COLORS.action)
      .attr("stroke-width", 1.5)
      .attr("stroke-dasharray", "4 2");

    // ── Speaker nodes (circles) ──────────────────────────────────────────────
    const speakerNodes = simNodes.filter((n) => n.type === "speaker");
    svg
      .selectAll<SVGCircleElement, SimNode>("circle.kg-speaker")
      .data(speakerNodes, (d) => d.id)
      .join(
        (enter) =>
          enter
            .append("circle")
            .attr("class", "kg-speaker")
            .call(
              d3.drag<SVGCircleElement, SimNode>()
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
            .on("mouseover", (event, d) => {
              const rect = el.getBoundingClientRect();
              setTooltip({
                visible: true,
                x: event.clientX - rect.left + 10,
                y: event.clientY - rect.top - 10,
                node: d,
              });
            })
            .on("mouseout", () => {
              setTooltip((prev) => ({ ...prev, visible: false }));
            })
      )
      .attr("r", 18)
      .attr("fill", NODE_COLORS.speaker)
      .attr("opacity", (d) => 0.6 + d.weight * 0.4)
      .attr("stroke", "rgba(255,255,255,0.2)")
      .attr("stroke-width", 1.5);

    // ── Speaker labels ───────────────────────────────────────────────────────
    svg
      .selectAll<SVGTextElement, SimNode>("text.kg-speaker-label")
      .data(speakerNodes, (d) => d.id)
      .join("text")
      .attr("class", "kg-speaker-label")
      .attr("text-anchor", "middle")
      .attr("font-size", 11)
      .attr("font-weight", "600")
      .attr("fill", "#f0fdf4")
      .attr("pointer-events", "none")
      .text((d) => d.label.replace("Speaker ", "S"));

    sim.nodes(simNodes);
    (sim.force("link") as d3.ForceLink<SimNode, SimEdge>).links(simEdges);
    sim.alpha(0.4).restart();

    sim.on("tick", () => {
      svg
        .selectAll<SVGLineElement, SimEdge>("line.kg-edge")
        .attr("x1", (d) => (d.source as SimNode).x ?? 0)
        .attr("y1", (d) => (d.source as SimNode).y ?? 0)
        .attr("x2", (d) => (d.target as SimNode).x ?? 0)
        .attr("y2", (d) => (d.target as SimNode).y ?? 0);

      svg
        .selectAll<SVGRectElement, SimNode>("rect.kg-decision")
        .attr(
          "transform",
          (d) => `translate(${(d.x ?? 0) - 7}, ${(d.y ?? 0) - 7}) rotate(45 7 7)`
        );

      svg
        .selectAll<SVGRectElement, SimNode>("rect.kg-topic")
        .attr("transform", (d) => `translate(${(d.x ?? 0) - 40}, ${(d.y ?? 0) - 11})`);

      svg
        .selectAll<SVGTextElement, SimNode>("text.kg-topic-label")
        .attr("x", (d) => d.x ?? 0)
        .attr("y", (d) => d.y ?? 0);

      svg
        .selectAll<SVGCircleElement, SimNode>("circle.kg-action")
        .attr("cx", (d) => d.x ?? 0)
        .attr("cy", (d) => d.y ?? 0);

      svg
        .selectAll<SVGCircleElement, SimNode>("circle.kg-speaker")
        .attr("cx", (d) => d.x ?? 0)
        .attr("cy", (d) => d.y ?? 0);

      svg
        .selectAll<SVGTextElement, SimNode>("text.kg-speaker-label")
        .attr("x", (d) => d.x ?? 0)
        .attr("y", (d) => (d.y ?? 0) + 32);
    });
  }, [nodes, edges]);

  return (
    <div style={{ position: "relative" }}>
      <svg
        ref={svgRef}
        style={{ width: "100%", height: 560, background: "#060d09", borderRadius: 12 }}
      >
        <defs>
          <marker
            id="kg-arrow"
            viewBox="0 0 10 10"
            refX="10"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(255,255,255,0.2)" />
          </marker>
        </defs>

        {/* Legend — top right */}
        {LEGEND_ITEMS.map((item, i) => (
          <g key={item.type} transform={`translate(${900}, ${20 + i * 22})`}>
            <circle r={5} cx={0} cy={0} fill={NODE_COLORS[item.type]} />
            <text x={10} y={4} fontSize={10} fill="#7a9e87">
              {item.label}
            </text>
          </g>
        ))}

        {/* Empty state */}
        {nodes.length === 0 && (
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

      {/* Hover tooltip */}
      {tooltip.visible && tooltip.node && (
        <div
          style={{
            position: "absolute",
            left: tooltip.x,
            top: tooltip.y,
            background: "#0c1510",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 8,
            padding: "8px 12px",
            fontSize: 12,
            color: "#f0fdf4",
            pointerEvents: "none",
            zIndex: 10,
            maxWidth: 200,
          }}
        >
          <p className="font-medium mb-1">{tooltip.node.label}</p>
          <p style={{ color: "#7a9e87" }}>
            Type: {tooltip.node.type}
          </p>
          <p style={{ color: "#7a9e87" }}>
            Weight: {tooltip.node.weight.toFixed(2)}
          </p>
        </div>
      )}
    </div>
  );
}
