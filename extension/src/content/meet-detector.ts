import type { ExtensionMessage, HollerSession } from "../types";

let audioCtx: AudioContext | null = null;
let workletNode: AudioWorkletNode | null = null;
let sourceNode: MediaStreamAudioSourceNode | null = null;
let ws: WebSocket | null = null;
let seq = 0;
let currentSession: HollerSession | null = null;

// --- Meeting presence detection ---

function getMeetingCode(): string | null {
  const match = location.pathname.match(/\/([a-z]{3}-[a-z]{4}-[a-z]{3})/);
  return match?.[1] ?? null;
}

const meetingCode = getMeetingCode();
if (meetingCode) {
  chrome.runtime.sendMessage({
    type: "MEET_DETECTED",
    tabId: 0, // background resolves actual tabId from sender
    meetingCode,
  } satisfies ExtensionMessage);
}

// Detect leaving via URL change (Meet is a SPA)
let lastPath = location.pathname;
new MutationObserver(() => {
  if (location.pathname !== lastPath) {
    lastPath = location.pathname;
    if (!getMeetingCode()) {
      chrome.runtime.sendMessage({ type: "MEET_LEFT", tabId: 0 } satisfies ExtensionMessage);
      teardown();
    }
  }
}).observe(document.body, { childList: true, subtree: true });

// --- Message handling from background ---

chrome.runtime.onMessage.addListener((message: ExtensionMessage) => {
  if (message.type === "SESSION_STARTED") {
    currentSession = message.session;
    setupAudioPipeline(message.session);
  } else if (message.type === "SESSION_ENDED") {
    teardown();
  }
});

// --- Audio pipeline: tabCapture → AudioWorklet → WebSocket ---

async function setupAudioPipeline(session: HollerSession): Promise<void> {
  try {
    // tabCapture must be initiated from a user gesture or content script context
    const stream = await new Promise<MediaStream>((resolve, reject) => {
      chrome.tabCapture.capture({ audio: true, video: false }, (s) => {
        if (!s) reject(new Error(chrome.runtime.lastError?.message ?? "tabCapture failed"));
        else resolve(s);
      });
    });

    ws = new WebSocket(session.wsUrl);
    ws.binaryType = "arraybuffer";

    await new Promise<void>((resolve, reject) => {
      ws!.onopen = () => resolve();
      ws!.onerror = () => reject(new Error("WebSocket connection failed"));
    });

    // Send session header as first text frame
    ws.send(JSON.stringify({ sessionId: session.sessionId, type: "session_start" }));

    audioCtx = new AudioContext({ sampleRate: 16000 });

    await audioCtx.audioWorklet.addModule(
      chrome.runtime.getURL("dist/worklet-processor.js")
    );

    sourceNode = audioCtx.createMediaStreamSource(stream);
    workletNode = new AudioWorkletNode(audioCtx, "pcm-extractor");

    workletNode.port.onmessage = (e: MessageEvent<{ pcm: Int16Array }>) => {
      if (ws?.readyState !== WebSocket.OPEN) return;
      // Binary frame: 8-byte header (seq u32, timestamp u32) + Int16 PCM payload
      const header = new ArrayBuffer(8);
      const hv = new DataView(header);
      hv.setUint32(0, seq++, true);
      hv.setUint32(4, Date.now() & 0xffffffff, true);
      const payload = new Uint8Array(8 + e.data.pcm.byteLength);
      payload.set(new Uint8Array(header), 0);
      payload.set(new Uint8Array(e.data.pcm.buffer), 8);
      ws.send(payload);
    };

    sourceNode.connect(workletNode);
    // Connect to destination so AudioContext stays active (required by browsers)
    workletNode.connect(audioCtx.destination);
  } catch (err) {
    console.error("[Holler] Audio pipeline failed:", err);
    teardown();
  }
}

function teardown() {
  workletNode?.disconnect();
  sourceNode?.disconnect();
  audioCtx?.close();
  ws?.close();
  audioCtx = null;
  workletNode = null;
  sourceNode = null;
  ws = null;
  seq = 0;
  currentSession = null;
}
