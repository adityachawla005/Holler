export interface HollerSession {
  sessionId: string;
  meetingCode: string;
  startedAt: number;
  wsUrl: string;
}

export type ExtensionMessage =
  | { type: "MEET_DETECTED"; tabId: number; meetingCode: string }
  | { type: "MEET_LEFT"; tabId: number }
  | { type: "START_CAPTURE"; tabId: number }
  | { type: "STOP_CAPTURE"; tabId: number }
  | { type: "SESSION_STARTED"; session: HollerSession; streamId: string }
  | { type: "SESSION_ENDED" };

export interface AudioChunkHeader {
  sessionId: string;
  seq: number;
  timestamp: number;
}
