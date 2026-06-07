// Tracks the running embedding mean per speaker per session
// Used to compute the mirroring coefficient (how much speaker B's embedding
// shifts toward speaker A's after A speaks)

interface SpeakerState {
  embeddingMean: number[];
  lastSpeakerId: string | null;
}

class DiarizationBuffer {
  private sessions = new Map<string, Map<string, number[]>>();
  private lastSpeaker = new Map<string, string | null>();

  update(sessionId: string, speakerId: string, embedding: number[]): void {
    let speakers = this.sessions.get(sessionId);
    if (!speakers) {
      speakers = new Map();
      this.sessions.set(sessionId, speakers);
    }

    const prev = speakers.get(speakerId);
    if (prev) {
      // Exponential moving average (α=0.3) keeps recent vocal character weighted higher
      const updated = prev.map((v, i) => 0.7 * v + 0.3 * embedding[i]);
      speakers.set(speakerId, updated);
    } else {
      speakers.set(speakerId, [...embedding]);
    }

    this.lastSpeaker.set(sessionId, speakerId);
  }

  computeMirroring(
    sessionId: string,
    speakerId: string,
    currentEmbedding: number[]
  ): number {
    const lastId = this.lastSpeaker.get(sessionId);
    if (!lastId || lastId === speakerId) return 0;

    const speakers = this.sessions.get(sessionId);
    const lastEmbedding = speakers?.get(lastId);
    if (!lastEmbedding) return 0;

    return cosineSimilarity(currentEmbedding, lastEmbedding);
  }

  clear(sessionId: string): void {
    this.sessions.delete(sessionId);
    this.lastSpeaker.delete(sessionId);
  }
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0, magA = 0, magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}

export const diarizationBuffer = new DiarizationBuffer();
