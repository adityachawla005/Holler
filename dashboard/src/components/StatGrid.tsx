import { motion } from "framer-motion";
import type { GraphNode } from "../types";

interface Props {
  nodes: GraphNode[];
  sessionStartMs?: number;
}

interface StatBox {
  label: string;
  value: string;
  accent?: boolean;
}

export function StatGrid({ nodes, sessionStartMs }: Props) {
  const speakerNodes = nodes.filter((n) => n.type === "speaker" && n.features);

  const totalSpeakers = new Set(speakerNodes.map((n) => n.features!.speakerId)).size;

  const timestamps = speakerNodes.map((n) => n.features!.timestamp);
  const minTs = timestamps.length > 0 ? Math.min(...timestamps) : (sessionStartMs ?? Date.now());
  const maxTs = timestamps.length > 0 ? Math.max(...timestamps) : minTs;
  const durationS = Math.round((maxTs - minTs) / 1000);

  // Format duration as m:ss
  const durationFormatted = durationS >= 60
    ? `${Math.floor(durationS / 60)}:${String(durationS % 60).padStart(2, "0")}`
    : `${durationS}s`;

  let peakSpeaker = "—";
  let peakEnergy = -Infinity;
  for (const n of speakerNodes) {
    if ((n.features?.energyLevel ?? 0) > peakEnergy) {
      peakEnergy = n.features!.energyLevel;
      peakSpeaker = n.features!.speakerId.replace("SPEAKER_", "S");
    }
  }

  // Count consensus events (windows where mirroring > 0.5)
  const consensusCount = speakerNodes.filter(
    (n) => (n.features?.mirroringCoeff ?? 0) > 0.5
  ).length;

  const stats: StatBox[] = [
    { label: "Speakers", value: String(totalSpeakers || "—") },
    { label: "Duration", value: durationS > 0 ? durationFormatted : "—" },
    { label: "Peak Influence", value: peakSpeaker, accent: true },
    { label: "Consensus Events", value: String(consensusCount || "0") },
  ];

  return (
    <div className="flex gap-3">
      {stats.map((s, i) => (
        <motion.div
          key={s.label}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: i * 0.06, duration: 0.3 }}
          className="flex-1 flex flex-col"
        >
          <span
            className="stat-value"
            style={{ color: s.accent ? "#22c55e" : "#f0fdf4" }}
          >
            {s.value}
          </span>
          <span className="label mt-1">{s.label}</span>
        </motion.div>
      ))}
    </div>
  );
}
