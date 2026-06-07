import type { ExtensionMessage } from "../types";

const statusEl = document.getElementById("status")!;
const btnEl = document.getElementById("btn") as HTMLButtonElement;

async function getActiveMeetTab(): Promise<chrome.tabs.Tab | null> {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (!tab?.url?.includes("meet.google.com")) return null;
  return tab;
}

async function init() {
  const tab = await getActiveMeetTab();

  if (!tab) {
    statusEl.textContent = "Open a Google Meet to use Holler.";
    btnEl.disabled = true;
    return;
  }

  const stored = await chrome.storage.session.get(`session_${tab.id}`);
  const active = !!stored[`session_${tab.id}`];

  statusEl.textContent = active ? "Listening..." : "Ready";
  btnEl.textContent = active ? "Stop" : "Start";

  btnEl.onclick = async () => {
    const msg: ExtensionMessage = active
      ? { type: "STOP_CAPTURE", tabId: tab.id! }
      : { type: "START_CAPTURE", tabId: tab.id! };
    await chrome.runtime.sendMessage(msg);
    window.close();
  };
}

init();
