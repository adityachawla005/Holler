import type { AudioChunk, AcousticFeatures } from "../types.js";
import { inferEmbedding } from "./modal-client.js";
import { diarizationBuffer } from "./diarization-buffer.js";
import { graphEngine } from "../graph/engine.js";
import { r2Archive } from "./r2-archive.js";

// Accumulate 1s of audio before sending to Modal (5 × 200ms chunks)
const CHUNKS_PER_INFERENCE = 5;
const sessionBuffers = new Map<string, AudioChunk[]>();

export async function processChunk(chunk: AudioChunk): Promise<void> {
  // Archive raw PCM to R2 (no-op if R2 not configured)
  r2Archive.append(chunk.sessionId, chunk.pcm);

  let buf = sessionBuffers.get(chunk.sessionId) ?? [];
  buf.push(chunk);
  sessionBuffers.set(chunk.sessionId, buf);

  if (buf.length < CHUNKS_PER_INFERENCE) return;

  // Take the accumulated window
  const window = buf.splice(0, CHUNKS_PER_INFERENCE);
  sessionBuffers.set(chunk.sessionId, buf);

  const pcmWindow = Buffer.concat(window.map((c) => c.pcm));
  const startTs = window[0].timestamp;

  // Fire to Modal — returns embedding + diarization segments
  const result = await inferEmbedding(chunk.sessionId, pcmWindow, startTs);

  for (const seg of result.segments) {
    const features: AcousticFeatures = {
      sessionId: chunk.sessionId,
      timestamp: seg.startMs,
      speakerId: seg.speakerId,
      energyLevel: seg.energyLevel,
      pitchVariance: seg.pitchVariance,
      speechRate: seg.speechRate,
      hesitationScore: seg.hesitationScore,
      mirroringCoeff: diarizationBuffer.computeMirroring(
        chunk.sessionId,
        seg.speakerId,
        seg.embeddingMean
      ),
    };

    diarizationBuffer.update(chunk.sessionId, seg.speakerId, seg.embeddingMean);
    graphEngine.ingest(features);
  }
}
