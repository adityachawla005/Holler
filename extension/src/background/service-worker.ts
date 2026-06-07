import type { ExtensionMessage, HollerSession } from "../types";

const SERVER_URL = "ws://localhost:3001";

interface ActiveCapture {
  tabId: number;
  session: HollerSession;
  // offscreen document handles the actual AudioContext + WS
}

const captures = new Map<number, ActiveCapture>();

chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage, _sender, sendResponse) => {
    switch (message.type) {
      case "MEET_DETECTED":
        handleMeetDetected(message.tabId, message.meetingCode);
        break;
      case "MEET_LEFT":
        handleMeetLeft(message.tabId);
        break;
      case "START_CAPTURE":
        startCapture(message.tabId).then(sendResponse);
        return true; // async
      case "STOP_CAPTURE":
        stopCapture(message.tabId).then(sendResponse);
        return true;
    }
  }
);

async function handleMeetDetected(tabId: number, meetingCode: string) {
  const session = await createSession(tabId, meetingCode);
  if (!session) return;
  // Auto-start capture when Meet is detected
  await startCapture(tabId);
}

async function handleMeetLeft(tabId: number) {
  await stopCapture(tabId);
}

async function createSession(
  tabId: number,
  meetingCode: string
): Promise<HollerSession | null> {
  try {
    const res = await fetch(`${SERVER_URL.replace("ws", "http")}/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ meetingCode }),
    });
    const session: HollerSession = await res.json();
    return session;
  } catch {
    console.error("[Holler] Failed to create session");
    return null;
  }
}

async function startCapture(tabId: number): Promise<void> {
  if (captures.has(tabId)) return;

  const tab = await chrome.tabs.get(tabId);
  const meetingCode = extractMeetingCode(tab.url ?? "");
  if (!meetingCode) return;

  const session = await createSession(tabId, meetingCode);
  if (!session) return;

  captures.set(tabId, { tabId, session });

  // Notify content script to begin streaming
  chrome.tabs.sendMessage(tabId, {
    type: "SESSION_STARTED",
    session,
  } satisfies ExtensionMessage);
}

async function stopCapture(tabId: number): Promise<void> {
  if (!captures.has(tabId)) return;
  captures.delete(tabId);

  chrome.tabs.sendMessage(tabId, {
    type: "SESSION_ENDED",
  } satisfies ExtensionMessage);
}

function extractMeetingCode(url: string): string | null {
  const match = url.match(/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/);
  return match?.[1] ?? null;
}
