// Archives raw PCM audio per session to Cloudflare R2
// Only runs if R2_ENDPOINT, R2_ACCESS_KEY, R2_SECRET_KEY, R2_BUCKET are set

import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

// ─── Config ───────────────────────────────────────────────────────────────────

const R2_ENDPOINT = process.env.R2_ENDPOINT ?? "";
const R2_ACCESS_KEY = process.env.R2_ACCESS_KEY ?? "";
const R2_SECRET_KEY = process.env.R2_SECRET_KEY ?? "";
const R2_BUCKET = process.env.R2_BUCKET ?? "holler-audio";

const r2Enabled =
  Boolean(R2_ENDPOINT) && Boolean(R2_ACCESS_KEY) && Boolean(R2_SECRET_KEY);

let s3Client: S3Client | null = null;

if (r2Enabled) {
  s3Client = new S3Client({
    region: "auto",
    endpoint: R2_ENDPOINT,
    credentials: {
      accessKeyId: R2_ACCESS_KEY,
      secretAccessKey: R2_SECRET_KEY,
    },
    // Cloudflare R2 does not require path-style; virtual-hosted is default
    forcePathStyle: false,
  });
  console.log("[r2-archive] R2 client initialized");
} else {
  console.log("[r2-archive] R2 not configured — audio archiving disabled");
}

// ─── R2Archive class ──────────────────────────────────────────────────────────

class R2Archive {
  /** Per-session in-memory buffer of raw PCM chunks */
  private buffers = new Map<string, Buffer[]>();

  /**
   * Append a PCM chunk to the in-memory buffer for this session.
   * No-op if R2 is not configured.
   */
  append(sessionId: string, chunk: Buffer): void {
    if (!r2Enabled) return;

    let chunks = this.buffers.get(sessionId);
    if (!chunks) {
      chunks = [];
      this.buffers.set(sessionId, chunks);
    }
    chunks.push(chunk);
  }

  /**
   * Flush the full buffer for a session to R2 as sessions/{sessionId}/audio.pcm.
   * Clears the in-memory buffer after upload.
   * No-op if R2 is not configured or buffer is empty.
   */
  async flush(sessionId: string): Promise<void> {
    if (!r2Enabled || !s3Client) return;

    const chunks = this.buffers.get(sessionId);
    if (!chunks || chunks.length === 0) {
      this.buffers.delete(sessionId);
      return;
    }

    const body = Buffer.concat(chunks);
    this.buffers.delete(sessionId);

    const key = `sessions/${sessionId}/audio.pcm`;

    try {
      await s3Client.send(
        new PutObjectCommand({
          Bucket: R2_BUCKET,
          Key: key,
          Body: body,
          ContentType: "application/octet-stream",
          Metadata: {
            "session-id": sessionId,
            "sample-rate": "16000",
            "encoding": "pcm_s16le",
            "channels": "1",
          },
        })
      );
      console.log(
        `[r2-archive] Uploaded session ${sessionId} audio (${body.byteLength} bytes) → ${R2_BUCKET}/${key}`
      );
    } catch (err) {
      console.error(`[r2-archive] Failed to upload session ${sessionId}:`, err);
    }
  }
}

export const r2Archive = new R2Archive();
