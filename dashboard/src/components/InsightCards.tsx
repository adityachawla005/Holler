import { motion, AnimatePresence } from "framer-motion";
import type { GraphNode } from "../types";

interface Insight {
  id: string;
  icon: string;
  title: string;
  body: string;
  severity: "low" | "medium" | "high";
  metrics: { label: string; value: string }[];
  timestampLabel?: string;
}

function deriveInsights(nodes: GraphNode[]): Insight[] {
  const insights: Insight[] = [];
  const speakerNodes = nodes.filter((n) => n.type === "speaker" && n.features);

  // Influence peak
  const byInfluence = [...speakerNodes].sort((a, b) => {
    const scoreA = (a.features?.energyLevel ?? 0) + (a.features?.mirroringCoeff ?? 0);
    const scoreB = (b.features?.energyLevel ?? 0) + (b.features?.mirroringCoeff ?? 0);
    return scoreB - scoreA;
  });
  if (byInfluence.length > 0) {
    const top = byInfluence[0];
    const f = top.features!;
    insights.push({
      id: `influence:${top.speakerId}`,
      icon: "⚡",
      title: "Influence Peak",
      body: `${top.speakerId?.replace("SPEAKER_", "Speaker ")} holds the highest acoustic energy and mirroring.`,
      severity: "low",
      metrics: [
        { label: "Energy", value: f.energyLevel.toFixed(2) },
        { label: "Mirroring", value: f.mirroringCoeff.toFixed(2) },
      ],
    });
  }

  // Engagement collapse
  for (const node of speakerNodes) {
    const f = node.features!;
    if (f.energyLevel < 0.15 && f.hesitationScore > 0.6) {
      insights.push({
        id: `dropout:${node.speakerId}`,
        icon: "💤",
        title: "Engagement Dropout",
        body: `${node.speakerId?.replace("SPEAKER_", "Speaker ")} has gone acoustically flat.`,
        severity: "high",
        metrics: [
          { label: "Energy", value: f.energyLevel.toFixed(2) },
          { label: "Hesitation", value: f.hesitationScore.toFixed(2) },
        ],
      });
    }
  }

  // Consensus
  const syncedSpeakers = speakerNodes.filter((n) => (n.features?.mirroringCoeff ?? 0) > 0.5);
  if (syncedSpeakers.length >= 2) {
    const avgMirroring =
      syncedSpeakers.reduce((a, n) => a + (n.features?.mirroringCoeff ?? 0), 0) /
      syncedSpeakers.length;
    insights.push({
      id: "consensus",
      icon: "🎯",
      title: "Consensus Signal",
      body: `${syncedSpeakers.length} speakers are acoustically aligned — likely consensus forming.`,
      severity: "low",
      metrics: [
        { label: "Speakers", value: String(syncedSpeakers.length) },
        { label: "Avg Mirroring", value: avgMirroring.toFixed(2) },
      ],
    });
  }

  // Unspoken topics
  for (const node of speakerNodes) {
    const f = node.features!;
    if (f.hesitationScore > 0.7 && f.speechRate < 0.5) {
      insights.push({
        id: `unspoken:${node.speakerId}`,
        icon: "🌀",
        title: "Unspoken Topic",
        body: `${node.speakerId?.replace("SPEAKER_", "Speaker ")} shows heavy hesitation with near-zero speech rate.`,
        severity: "medium",
        metrics: [
          { label: "Hesitation", value: f.hesitationScore.toFixed(2) },
          { label: "Speech Rate", value: f.speechRate.toFixed(2) },
        ],
      });
    }
  }

  return insights.slice(0, 4);
}

const BORDER_COLORS = {
  low: "#22c55e",
  medium: "#f59e0b",
  high: "#ef4444",
};

interface Props {
  nodes: GraphNode[];
}

export function InsightCards({ nodes }: Props) {
  const insights = deriveInsights(nodes);

  return (
    <div className="flex flex-col gap-2">
      <AnimatePresence>
        {insights.map((insight, i) => (
          <motion.div
            key={insight.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ delay: i * 0.08, duration: 0.25 }}
            className="card px-3 py-3"
            style={{
              borderLeft: `2px solid ${BORDER_COLORS[insight.severity]}`,
            }}
          >
            {/* Header row */}
            <div className="flex items-center gap-2 mb-1.5">
              <span style={{ fontSize: 13 }}>{insight.icon}</span>
              <p className="text-sm font-medium" style={{ color: "#f0fdf4" }}>
                {insight.title}
              </p>
            </div>

            {/* Body */}
            <p className="text-xs mb-2" style={{ color: "#7a9e87" }}>
              {insight.body}
            </p>

            {/* Metric chips */}
            <div className="flex flex-wrap gap-1.5">
              {insight.metrics.map((m) => (
                <span
                  key={m.label}
                  className="text-xs px-2 py-0.5 rounded-full"
                  style={{
                    background: "rgba(255,255,255,0.05)",
                    color: "#7a9e87",
                    border: "1px solid rgba(255,255,255,0.06)",
                  }}
                >
                  {m.label}: <span style={{ color: "#f0fdf4" }}>{m.value}</span>
                </span>
              ))}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>

      {insights.length === 0 && (
        <p className="text-sm" style={{ color: "#4a6a55" }}>
          Listening for patterns...
        </p>
      )}
    </div>
  );
}
