import type { AudioChunk } from "../types.js";
import { processChunk } from "./processor.js";

// Simple in-process queue — replace with BullMQ/Redis queue for horizontal scale
class AudioQueue {
  private processing = false;
  private queue: AudioChunk[] = [];

  push(chunk: AudioChunk) {
    this.queue.push(chunk);
    if (!this.processing) this.drain();
  }

  private async drain() {
    this.processing = true;
    while (this.queue.length > 0) {
      const chunk = this.queue.shift()!;
      try {
        await processChunk(chunk);
      } catch (err) {
        console.error("[queue] processChunk failed:", err);
      }
    }
    this.processing = false;
  }
}

export const audioQueue = new AudioQueue();
