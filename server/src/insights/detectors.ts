import type { GraphNode } from "../types.js";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface InfluencePeakResult {
  speakerId: string;
  score: number;
}

export interface EngagementCollapseResult {
  speakerId: string;
  energyLevel: number;
  hesitationScore: number;
}

export interface ConsensusFormationResult {
  formed: boolean;
  timestamp?: number;
  speakers?: string[];
}

export interface AbandonedTopicResult {
  speakerId: string;
  hesitationScore: number;
  speechRate: number;
}

// ─── Detectors ───────────────────────────────────────────────────────────────

/**
 * detectInfluencePeaks — returns the speaker with the highest combined
 * energy + mirroringCoeff score.
 */
export function detectInfluencePeaks(nodes: GraphNode[]): InfluencePeakResult | null {
  const speakerNodes = nodes.filter((n) => n.type === "speaker" && n.features);
  if (speakerNodes.length === 0) return null;

  let topSpeaker: string | null = null;
  let topScore = -Infinity;

  for (const node of speakerNodes) {
    const f = node.features!;
    const score = f.energyLevel + f.mirroringCoeff;
    if (score > topScore) {
      topScore = score;
      topSpeaker = f.speakerId;
    }
  }

  if (!topSpeaker) return null;
  return { speakerId: topSpeaker, score: topScore };
}

/**
 * detectEngagementCollapse — returns speakers with energy < 0.15 AND
 * hesitation > 0.6 (acoustically flat / disengaged).
 */
export function detectEngagementCollapse(nodes: GraphNode[]): EngagementCollapseResult[] {
  const speakerNodes = nodes.filter((n) => n.type === "speaker" && n.features);
  const results: EngagementCollapseResult[] = [];

  for (const node of speakerNodes) {
    const f = node.features!;
    if (f.energyLevel < 0.15 && f.hesitationScore > 0.6) {
      results.push({
        speakerId: f.speakerId,
        energyLevel: f.energyLevel,
        hesitationScore: f.hesitationScore,
      });
    }
  }

  return results;
}

/**
 * detectConsensusFormation — returns true + timestamp if multiple speakers
 * all have mirroringCoeff > 0.5 at the same timeWindow bucket.
 */
export function detectConsensusFormation(nodes: GraphNode[]): ConsensusFormationResult {
  const speakerNodes = nodes.filter((n) => n.type === "speaker" && n.features);
  if (speakerNodes.length < 2) return { formed: false };

  // Group by 5s time-window bucket (same bucketing as engine.ts)
  const WINDOW_MS = 5000;
  const windowMap = new Map<number, { speakers: string[]; timestamp: number }>();

  for (const node of speakerNodes) {
    const f = node.features!;
    if (f.mirroringCoeff > 0.5) {
      const bucket = Math.floor(f.timestamp / WINDOW_MS) * WINDOW_MS;
      let entry = windowMap.get(bucket);
      if (!entry) {
        entry = { speakers: [], timestamp: f.timestamp };
        windowMap.set(bucket, entry);
      }
      if (!entry.speakers.includes(f.speakerId)) {
        entry.speakers.push(f.speakerId);
      }
    }
  }

  // Find a window where multiple speakers are all in sync
  for (const [, entry] of windowMap) {
    if (entry.speakers.length >= 2) {
      return { formed: true, timestamp: entry.timestamp, speakers: entry.speakers };
    }
  }

  return { formed: false };
}

/**
 * detectAbandonedTopics — returns speakers with hesitationScore > 0.7
 * AND speechRate near 0 (speaker trailed off / abandoned their thread).
 */
export function detectAbandonedTopics(nodes: GraphNode[]): AbandonedTopicResult[] {
  const speakerNodes = nodes.filter((n) => n.type === "speaker" && n.features);
  const results: AbandonedTopicResult[] = [];

  for (const node of speakerNodes) {
    const f = node.features!;
    if (f.hesitationScore > 0.7 && f.speechRate < 0.5) {
      results.push({
        speakerId: f.speakerId,
        hesitationScore: f.hesitationScore,
        speechRate: f.speechRate,
      });
    }
  }

  return results;
}
