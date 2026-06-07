import { useEffect, useRef } from "react";
import type { MeetingNote } from "../types";

interface Props {
  notes: MeetingNote[];
}

const TYPE_CONFIG: Record<
  MeetingNote["type"],
  { icon: string; borderColor: string; label: string }
> = {
  decision: { icon: "🎯", borderColor: "#22c55e", label: "Decision" },
  action: { icon: "✅", borderColor: "#60a5fa", label: "Action Item" },
  topic: { icon: "📌", borderColor: "#f59e0b", label: "Topic" },
  highlight: { icon: "💬", borderColor: "#f0fdf4", label: "Highlight" },
};

function formatTime(ms: number): string {
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function MeetingNotes({ notes }: Props) {
  const bottomRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to latest
  useEffect(() => {
    if (notes.length > 0) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [notes.length]);

  const isLive = notes.length > 0;

  return (
    <div className="card" style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      {/* Sticky header */}
      <div
        className="flex items-center gap-2 px-4 py-3"
        style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
      >
        <span className="text-sm font-semibold" style={{ color: "#f0fdf4" }}>
          Meeting Notes
        </span>
        {isLive && (
          <span
            className="w-2 h-2 rounded-full"
            style={{
              background: "#22c55e",
              animation: "pulse-glow 2s ease-in-out infinite",
            }}
          />
        )}
        <span className="label ml-auto">{notes.length} note{notes.length !== 1 ? "s" : ""}</span>
      </div>

      {/* Notes list */}
      <div
        className="flex-1 overflow-y-auto p-4"
        style={{ maxHeight: 560 }}
      >
        {notes.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <span
              className="w-3 h-3 rounded-full"
              style={{
                background: "#22c55e",
                opacity: 0.4,
                animation: "pulse-glow 2s ease-in-out infinite",
              }}
            />
            <p className="text-sm" style={{ color: "#4a6a55" }}>
              Listening for key moments...
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {notes.map((note) => {
              const config = TYPE_CONFIG[note.type];
              return (
                <div
                  key={note.id}
                  className="card-elevated px-3 py-3"
                  style={{
                    borderLeft: `2px solid ${config.borderColor}`,
                  }}
                >
                  {/* Note header */}
                  <div className="flex items-center gap-2 mb-1.5">
                    <span style={{ fontSize: 13 }}>{config.icon}</span>
                    <span
                      className="text-xs font-medium uppercase"
                      style={{ color: config.borderColor, letterSpacing: "0.06em" }}
                    >
                      {config.label}
                    </span>
                    <span
                      className="ml-auto text-xs px-2 py-0.5 rounded-full"
                      style={{
                        background: "rgba(255,255,255,0.05)",
                        color: "#7a9e87",
                        border: "1px solid rgba(255,255,255,0.06)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {formatTime(note.timestampMs)}
                    </span>
                  </div>

                  {/* Speaker label */}
                  <p className="text-xs mb-1" style={{ color: "#7a9e87" }}>
                    {note.speaker.replace("SPEAKER_", "Speaker ")}
                  </p>

                  {/* Note text */}
                  <p className="text-sm" style={{ color: "#f0fdf4" }}>
                    {note.text}
                  </p>

                  {/* Confidence chip */}
                  <div className="mt-2">
                    <span
                      className="text-xs px-2 py-0.5 rounded-full"
                      style={{
                        background: "rgba(255,255,255,0.04)",
                        color: "#4a6a55",
                        border: "1px solid rgba(255,255,255,0.05)",
                      }}
                    >
                      confidence: {(note.confidence * 100).toFixed(0)}%
                    </span>
                  </div>
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}
      </div>
    </div>
  );
}
