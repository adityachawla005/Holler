import { motion } from "framer-motion";
import type { GraphNode } from "../types";
import { Tooltip } from "./ui/tooltip";

interface Props {
  nodes: GraphNode[];
}

interface SpeakerScore {
  speakerId: string;
  label: string;
  score: number; // 0–1 normalised
  raw: number;
  pct: string;
}

export function DominanceBar({ nodes }: Props) {
  const speakerNodes = nodes.filter((n) => n.type === "speaker" && n.features);

  if (speakerNodes.length === 0) {
    return (
      <div className="card p-4">
        <p className="label mb-3">Speaker Influence</p>
        <p className="text-sm" style={{ color: "#4a6a55" }}>
          Waiting for speakers...
        </p>
      </div>
    );
  }

  const rawScores = speakerNodes.map((n) => {
    const f = n.features!;
    const raw = f.energyLevel + f.mirroringCoeff;
    return {
      speakerId: f.speakerId,
      label: f.speakerId.replace("SPEAKER_", "S"),
      score: 0,
      raw,
      pct: "",
    };
  });

  const maxRaw = Math.max(...rawScores.map((s) => s.raw), 1);
  const scored: SpeakerScore[] = rawScores
    .map((s) => ({
      ...s,
      score: s.raw / maxRaw,
      pct: `${Math.round((s.raw / maxRaw) * 100)}%`,
    }))
    .sort((a, b) => b.score - a.score);

  return (
    <div className="card p-4">
      <p className="label mb-4">Speaker Influence</p>
      <div className="flex flex-col gap-3">
        {scored.map((s) => (
          <div key={s.speakerId}>
            <div className="flex justify-between items-center mb-1.5">
              <span className="text-sm font-medium" style={{ color: "#f0fdf4" }}>
                {s.label}
              </span>
              <Tooltip
                content={`Score: ${s.raw.toFixed(4)} (energy + mirroring)`}
                side="left"
              >
                <span
                  className="text-xs font-mono cursor-default"
                  style={{ color: "#7a9e87" }}
                >
                  {s.pct}
                </span>
              </Tooltip>
            </div>
            <Tooltip
              content={`${s.label}: ${s.pct} relative influence`}
              side="top"
            >
              <div
                className="relative h-1.5 rounded-full overflow-hidden cursor-default"
                style={{ background: "rgba(255,255,255,0.06)" }}
              >
                <motion.div
                  className="absolute left-0 top-0 h-full rounded-full"
                  style={{
                    background: "linear-gradient(90deg, #16a34a, #22c55e)",
                  }}
                  initial={{ width: 0 }}
                  animate={{ width: `${s.score * 100}%` }}
                  transition={{ duration: 0.6, ease: "easeOut" }}
                />
              </div>
            </Tooltip>
          </div>
        ))}
      </div>
    </div>
  );
}
