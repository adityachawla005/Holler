import { nanoid } from "nanoid";
import type { Session } from "./types.js";

class SessionStore {
  private sessions = new Map<string, Session>();

  create(meetingCode: string): Session {
    const sessionId = nanoid(12);
    const session: Session = {
      sessionId,
      meetingCode,
      startedAt: Date.now(),
      wsUrl: `ws://localhost:3001/ws/audio/${sessionId}`,
    };
    this.sessions.set(sessionId, session);
    return session;
  }

  get(sessionId: string): Session | undefined {
    return this.sessions.get(sessionId);
  }

  delete(sessionId: string): void {
    this.sessions.delete(sessionId);
  }
}

export const sessionStore = new SessionStore();
