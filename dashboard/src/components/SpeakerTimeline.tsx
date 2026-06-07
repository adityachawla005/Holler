import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
  ReferenceLine,
} from "recharts";
import type { GraphNode } from "../types";

interface Props {
  nodes: GraphNode[];
}

interface TimePoint {
  ts: number;
  [speakerId: string]: number;
}

// Per-speaker distinct colors
const SPEAKER_COLORS = [
  "#22c55e", // green
  "#60a5fa", // blue
  "#f59e0b", // amber
  "#c084fc", // purple
  "#f87171", // red
  "#34d399", // teal
];

function formatTs(ms: number): string {
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function SpeakerTimeline({ nodes }: Props) {
  const speakerNodes = nodes.filter((n) => n.type === "speaker" && n.features);

  // Group by 2s buckets
  const buckets = new Map<number, TimePoint>();
  for (const node of speakerNodes) {
    const f = node.features!;
    const bucket = Math.floor(f.timestamp / 2000) * 2000;
    const entry = buckets.get(bucket) ?? { ts: bucket };
    entry[f.speakerId] = Math.max(entry[f.speakerId] ?? 0, f.energyLevel);
    buckets.set(bucket, entry);
  }

  const data = Array.from(buckets.values()).sort((a, b) => a.ts - b.ts);
  const speakers = [...new Set(speakerNodes.map((n) => n.speakerId!))];

  // Detect consensus events for reference lines (multiple speakers mirroring)
  const consensusPoints: number[] = [];
  for (const node of speakerNodes) {
    const f = node.features!;
    if (f.mirroringCoeff > 0.55) {
      const bucket = Math.floor(f.timestamp / 2000) * 2000;
      if (!consensusPoints.includes(bucket)) {
        consensusPoints.push(bucket);
      }
    }
  }

  return (
    <div className="card p-4" style={{ minHeight: 280 }}>
      <p className="label mb-3">Acoustic Energy & AI Analysis</p>
      <ResponsiveContainer width="100%" height={240}>
        <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
          <defs>
            {speakers.map((s, i) => {
              const color = SPEAKER_COLORS[i % SPEAKER_COLORS.length];
              return (
                <linearGradient key={s} id={`timeline-grad-${i}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={color} stopOpacity={0.3} />
                  <stop offset="95%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              );
            })}
          </defs>

          <CartesianGrid
            strokeDasharray="0"
            stroke="rgba(255,255,255,0.04)"
            vertical={false}
          />

          <XAxis
            dataKey="ts"
            tickFormatter={formatTs}
            stroke="rgba(255,255,255,0.08)"
            tick={{ fontSize: 10, fill: "#7a9e87" }}
            tickLine={false}
          />
          <YAxis
            domain={[0, 1]}
            stroke="rgba(255,255,255,0.08)"
            tick={{ fontSize: 10, fill: "#7a9e87" }}
            tickLine={false}
            label={{
              value: "Energy",
              angle: -90,
              position: "insideLeft",
              offset: 12,
              style: { fill: "#7a9e87", fontSize: 10 },
            }}
          />

          <Tooltip
            formatter={(v: number, name: string) => [
              v.toFixed(2),
              name.replace("SPEAKER_", "Speaker "),
            ]}
            labelFormatter={(v) => `t=${formatTs(Number(v))}`}
            contentStyle={{
              background: "#0c1510",
              border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: 8,
              color: "#f0fdf4",
              fontSize: 12,
            }}
          />

          <Legend
            wrapperStyle={{ fontSize: 11, color: "#7a9e87" }}
            formatter={(value) => value.replace("SPEAKER_", "S")}
          />

          {/* Consensus reference lines */}
          {consensusPoints.slice(0, 5).map((ts) => (
            <ReferenceLine
              key={ts}
              x={ts}
              stroke="rgba(34,197,94,0.25)"
              strokeDasharray="4 3"
              label={{ value: "sync", position: "top", fontSize: 9, fill: "#22c55e" }}
            />
          ))}

          {speakers.map((s, i) => {
            const color = SPEAKER_COLORS[i % SPEAKER_COLORS.length];
            return (
              <Area
                key={s}
                type="monotone"
                dataKey={s}
                stroke={color}
                strokeWidth={2}
                fill={`url(#timeline-grad-${i})`}
                name={s}
                dot={false}
                activeDot={{ r: 4, fill: color, stroke: "rgba(255,255,255,0.3)", strokeWidth: 1 }}
              />
            );
          })}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
