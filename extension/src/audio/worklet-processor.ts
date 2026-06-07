// Runs inside AudioWorkletGlobalScope — no DOM, no chrome APIs
// Collects Float32 samples, converts to Int16 PCM, posts to main thread

const SAMPLE_RATE = 16000;
const CHUNK_MS = 200;
const CHUNK_FRAMES = (SAMPLE_RATE * CHUNK_MS) / 1000; // 3200 frames per chunk

class PcmExtractorProcessor extends AudioWorkletProcessor {
  private buffer: Float32Array;
  private writePos = 0;

  constructor() {
    super();
    this.buffer = new Float32Array(CHUNK_FRAMES);
  }

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0]?.[0];
    if (!input) return true;

    let readPos = 0;
    while (readPos < input.length) {
      const space = CHUNK_FRAMES - this.writePos;
      const toCopy = Math.min(space, input.length - readPos);

      this.buffer.set(input.subarray(readPos, readPos + toCopy), this.writePos);
      this.writePos += toCopy;
      readPos += toCopy;

      if (this.writePos === CHUNK_FRAMES) {
        this.port.postMessage({ pcm: this.toInt16(this.buffer) }, []);
        this.writePos = 0;
      }
    }

    return true;
  }

  private toInt16(float32: Float32Array): Int16Array {
    const int16 = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const clamped = Math.max(-1, Math.min(1, float32[i]));
      int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    }
    return int16;
  }
}

registerProcessor("pcm-extractor", PcmExtractorProcessor);
