/**
 * Generates meeting notes from acoustic events — no transcription needed.
 * Uses acoustic patterns as proxies for meeting events.
 */
import type { AcousticFeatures, MeetingNote } from "../types.js";

// Track last emission time per (sessionId, speakerId, type) to deduplicate
const lastEmitted = new Map<string, number>();

function dedupeKey(sessionId: string, speakerId: string, type: string): string {
  return `${sessionId}:${speakerId}:${type}`;
}

function shouldEmit(sessionId: string, speakerId: string, type: string, nowMs: number): boolean {
  const key = dedupeKey(sessionId, speakerId, type);
  const last = lastEmitted.get(key) ?? 0;
  if (nowMs - last < 10_000) return false;
  lastEmitted.set(key, nowMs);
  return true;
}

// Track per-session state for multi-window analysis
interface SessionState {
  // speakerId → ring of last N energy values (for dropout detection)
  energyHistory: Map<string, number[]>;
  // speakerId → last features
  lastFeatures: Map<string, AcousticFeatures>;
}
const sessionStates = new Map<string, SessionState>();

function getSessionState(sessionId: string): SessionState {
  let state = sessionStates.get(sessionId);
  if (!state) {
    state = { energyHistory: new Map(), lastFeatures: new Map() };
    sessionStates.set(sessionId, state);
  }
  return state;
}

let noteCounter = 0;

function makeNote(
  type: MeetingNote["type"],
  text: string,
  speaker: string,
  timestampMs: number,
  confidence: number,
  acousticTrigger: MeetingNote["acousticTrigger"]
): MeetingNote {
  noteCounter += 1;
  return {
    id: `note-${Date.now()}-${noteCounter}`,
    type,
    text,
    speaker,
    timestampMs,
    confidence,
    acousticTrigger,
  };
}

// We need to track all current speakers' features for consensus detection
const sessionCurrentFeatures = new Map<string, Map<string, AcousticFeatures>>();

export const momGenerator = {
  /**
   * Ingest a single speaker's acoustic features.
   * Returns a MeetingNote if a notable event is detected, or null.
   */
  ingest(features: AcousticFeatures): MeetingNote | null {
    const { sessionId, speakerId, timestamp } = features;
    const nowMs = timestamp;

    // Store current features per speaker
    let speakerMap = sessionCurrentFeatures.get(sessionId);
    if (!speakerMap) {
      speakerMap = new Map();
      sessionCurrentFeatures.set(sessionId, speakerMap);
    }
    speakerMap.set(speakerId, features);

    const state = getSessionState(sessionId);

    // Update energy history (last 3 readings)
    const hist = state.energyHistory.get(speakerId) ?? [];
    hist.push(features.energyLevel);
    if (hist.length > 3) hist.shift();
    state.energyHistory.set(speakerId, hist);
    state.lastFeatures.set(speakerId, features);

    // ── 1. Dropout detection (energyLevel < 0.1 for 2+ consecutive windows) ──
    if (hist.length >= 2 && hist.every((v) => v < 0.1)) {
      if (shouldEmit(sessionId, speakerId, "dropout", nowMs)) {
        return makeNote(
          "highlight",
          `Acoustic disengagement detected — ${speakerId.replace("SPEAKER_", "Speaker ")}`,
          speakerId,
          nowMs,
          0.75,
          "dropout"
        );
      }
    }

    // ── 2. Energy peak → Highlight ───────────────────────────────────────────
    if (features.energyLevel > 0.8) {
      if (shouldEmit(sessionId, speakerId, "energy_peak", nowMs)) {
        return makeNote(
          "highlight",
          `Strong assertion by ${speakerId.replace("SPEAKER_", "Speaker ")}`,
          speakerId,
          nowMs,
          0.8,
          "energy_peak"
        );
      }
    }

    // ── 3. Hesitation → Topic ────────────────────────────────────────────────
    if (features.hesitationScore > 0.65 && features.speechRate < 2.5) {
      if (shouldEmit(sessionId, speakerId, "topic", nowMs)) {
        return makeNote(
          "topic",
          `Unresolved topic raised by ${speakerId.replace("SPEAKER_", "Speaker ")}`,
          speakerId,
          nowMs,
          0.65,
          "hesitation"
        );
      }
    }

    // ── 4. Consensus → Decision (requires ≥2 speakers with mirroring > 0.55) ─
    const allFeatures = Array.from(speakerMap.values());
    const syncedSpeakers = allFeatures.filter((f) => f.mirroringCoeff > 0.55);
    if (syncedSpeakers.length >= 2) {
      // Use highest-energy speaker as the "decider"
      const topSpeaker = syncedSpeakers.reduce((a, b) =>
        a.energyLevel > b.energyLevel ? a : b
      );
      const consensusSpeakerId = topSpeaker.speakerId;
      if (shouldEmit(sessionId, consensusSpeakerId, "decision", nowMs)) {
        return makeNote(
          "decision",
          `Consensus signal detected — likely decision point`,
          consensusSpeakerId,
          nowMs,
          0.72,
          "consensus"
        );
      }
    }

    return null;
  },
};
