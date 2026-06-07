// HTTP client for the Modal GPU inference endpoint

const MODAL_ENDPOINT = process.env.MODAL_ENDPOINT ?? "http://localhost:8000";
const MODAL_TOKEN = process.env.MODAL_TOKEN ?? "";

export interface InferenceSegment {
  speakerId: string;
  startMs: number;
  endMs: number;
  embeddingMean: number[];
  energyLevel: number;
  pitchVariance: number;
  speechRate: number;
  hesitationScore: number;
}

export interface InferenceResult {
  sessionId: string;
  segments: InferenceSegment[];
}

export async function inferEmbedding(
  sessionId: string,
  pcm: Buffer,
  startTs: number
): Promise<InferenceResult> {
  const res = await fetch(`${MODAL_ENDPOINT}/infer`, {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-Session-Id": sessionId,
      "X-Start-Ts": String(startTs),
      ...(MODAL_TOKEN ? { Authorization: `Bearer ${MODAL_TOKEN}` } : {}),
    },
    body: pcm,
  });

  if (!res.ok) {
    throw new Error(`Modal inference failed: ${res.status} ${await res.text()}`);
  }

  return res.json() as Promise<InferenceResult>;
}
