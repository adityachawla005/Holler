import { useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useGraphSocket } from "./hooks/useGraphSocket";
import { ForceGraph } from "./components/ForceGraph";
import { SpeakerTimeline } from "./components/SpeakerTimeline";
import { InsightCards } from "./components/InsightCards";
import { DominanceBar } from "./components/DominanceBar";
import { MeetingNotes } from "./components/MeetingNotes";
import { KnowledgeGraph } from "./components/KnowledgeGraph";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Auth } from "./components/Auth";
import { supabase, supabaseEnabled } from "./lib/supabase";
import type { User } from "@supabase/supabase-js";
import type { GraphNode, GraphEdge } from "./types";
import type { PostMeetingPayload } from "./hooks/useGraphSocket";

type Tab = "overview" | "live" | "analytics" | "notes" | "knowledge";

// ── Inline SVG nav icons ──────────────────────────────────────────────────────
function GridIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </svg>
  );
}
function WaveIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M2 12h3l2.5-7 4 14 3-9 2.5 4L18 12h4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function BarIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <line x1="18" y1="20" x2="18" y2="10" />
      <line x1="12" y1="20" x2="12" y2="4" />
      <line x1="6" y1="20" x2="6" y2="14" />
    </svg>
  );
}
function DocIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M14 2H6a2 2 0 0 0-2 2v16c0 1.1.9 2 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  );
}
function NodeIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="12" cy="4" r="2" />
      <circle cx="4" cy="20" r="2" />
      <circle cx="20" cy="20" r="2" />
      <line x1="12" y1="6" x2="12" y2="10" />
      <line x1="12" y1="12" x2="5" y2="18" />
      <line x1="12" y1="12" x2="19" y2="18" />
    </svg>
  );
}

const NAV_ITEMS: { id: Tab; label: string; Icon: () => React.ReactElement }[] = [
  { id: "overview", label: "Overview", Icon: GridIcon },
  { id: "live", label: "Live Capture", Icon: WaveIcon },
  { id: "analytics", label: "Analytics", Icon: BarIcon },
  { id: "notes", label: "Notes", Icon: DocIcon },
  { id: "knowledge", label: "Knowledge", Icon: NodeIcon },
];

// ── Stats hook ────────────────────────────────────────────────────────────────
function useStats(nodes: GraphNode[]) {
  return useMemo(() => {
    const sn = nodes.filter((n) => n.type === "speaker" && n.features);
    const totalSpeakers = new Set(sn.map((n) => n.features!.speakerId)).size;
    const timestamps = sn.map((n) => n.features!.timestamp);
    const minTs = timestamps.length > 0 ? Math.min(...timestamps) : Date.now();
    const maxTs = timestamps.length > 0 ? Math.max(...timestamps) : minTs;
    const durationS = Math.round((maxTs - minTs) / 1000);
    const durationFmt =
      durationS >= 60
        ? `${Math.floor(durationS / 60)}:${String(durationS % 60).padStart(2, "0")}`
        : `${durationS}s`;

    const avgEnergy =
      sn.length > 0
        ? sn.reduce((a, n) => a + n.features!.energyLevel, 0) / sn.length
        : 0;
    const avgHesitation =
      sn.length > 0
        ? sn.reduce((a, n) => a + n.features!.hesitationScore, 0) / sn.length
        : 0;
    const avgSpeechRate =
      sn.length > 0
        ? sn.reduce((a, n) => a + n.features!.speechRate, 0) / sn.length
        : 0;
    const consensusCount = sn.filter(
      (n) => (n.features?.mirroringCoeff ?? 0) > 0.5
    ).length;

    let peakSpeaker = "—";
    let peakEnergy = -Infinity;
    for (const n of sn) {
      if ((n.features?.energyLevel ?? 0) > peakEnergy) {
        peakEnergy = n.features!.energyLevel;
        peakSpeaker = n.features!.speakerId.replace("SPEAKER_", "S");
      }
    }

    return {
      totalSpeakers,
      durationS,
      durationFmt,
      avgEnergy,
      avgHesitation,
      avgSpeechRate,
      consensusCount,
      peakSpeaker,
    };
  }, [nodes]);
}

// ── Small metric card ─────────────────────────────────────────────────────────
interface MetricCardProps {
  label: string;
  value: string;
  sub?: string;
  accent?: boolean;
}
function MetricCard({ label, value, sub, accent }: MetricCardProps) {
  return (
    <div
      style={{
        background: "#0d1510",
        border: "1px solid rgba(255,255,255,0.05)",
        borderRadius: 10,
        padding: "16px 18px",
      }}
    >
      <p
        style={{
          fontSize: "0.7rem",
          color: "#7a9e87",
          letterSpacing: "0.04em",
          textTransform: "uppercase",
          marginBottom: 8,
        }}
      >
        {label}
      </p>
      <p
        style={{
          fontSize: "1.875rem",
          fontWeight: 700,
          lineHeight: 1,
          color: accent ? "#22c55e" : "#f0fdf4",
          marginBottom: sub ? 4 : 0,
        }}
      >
        {value}
      </p>
      {sub && (
        <p style={{ fontSize: "0.7rem", color: "#4a6a55", marginTop: 4 }}>{sub}</p>
      )}
    </div>
  );
}

// ── Overview tab content ──────────────────────────────────────────────────────
interface OverviewProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  stats: ReturnType<typeof useStats>;
  sessionId: string | null;
  connected: boolean;
  postMeeting: PostMeetingPayload | null;
}

function OverviewContent({
  nodes,
  edges: _edges,
  stats,
  sessionId,
  connected,
  postMeeting,
}: OverviewProps) {
  const {
    totalSpeakers,
    durationS,
    durationFmt,
    avgEnergy,
    avgHesitation,
    avgSpeechRate,
    consensusCount,
    peakSpeaker,
  } = stats;

  const SPEAKER_COLORS = ["#22c55e", "#60a5fa", "#f59e0b"];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Row 1: hero card + right metrics */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)",
          gap: 14,
          alignItems: "stretch",
        }}
      >
        {/* Hero overview card */}
        <div
          style={{
            background: "#0d1510",
            border: "1px solid rgba(255,255,255,0.05)",
            borderRadius: 12,
            padding: "28px 28px 24px",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              marginBottom: 24,
            }}
          >
            <div>
              <p
                style={{
                  fontSize: "0.7rem",
                  color: "#7a9e87",
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  marginBottom: 10,
                }}
              >
                Session Overview
              </p>
              <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                <span
                  style={{
                    fontSize: "3.75rem",
                    fontWeight: 800,
                    lineHeight: 1,
                    color: sessionId ? "#f0fdf4" : "#2d4a35",
                    letterSpacing: "-0.02em",
                  }}
                >
                  {sessionId ? (durationS > 0 ? durationFmt : "0s") : "—"}
                </span>
                <span style={{ fontSize: "0.8125rem", color: "#4a6a55" }}>
                  {sessionId ? "duration" : "no active session"}
                </span>
              </div>
            </div>

            {sessionId && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "5px 14px",
                  borderRadius: 9999,
                  background: connected
                    ? "rgba(34,197,94,0.08)"
                    : "rgba(255,255,255,0.04)",
                  border: `1px solid ${connected ? "rgba(34,197,94,0.2)" : "rgba(255,255,255,0.07)"}`,
                }}
              >
                <motion.span
                  animate={
                    connected && !postMeeting
                      ? { opacity: [1, 0.3, 1] }
                      : { opacity: 1 }
                  }
                  transition={{ duration: 2, repeat: Infinity }}
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: "50%",
                    background: connected ? "#22c55e" : "#4a6a55",
                    display: "inline-block",
                  }}
                />
                <span
                  style={{
                    fontSize: "0.75rem",
                    color: connected ? "#22c55e" : "#4a6a55",
                  }}
                >
                  {postMeeting ? "Ended" : connected ? "Live" : "Connecting…"}
                </span>
              </div>
            )}
          </div>

          {/* Active speakers bar */}
          <div style={{ marginBottom: 16 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                marginBottom: 8,
              }}
            >
              <span
                style={{ fontSize: "0.75rem", color: "#7a9e87" }}
              >
                Active Speakers
              </span>
              <span
                style={{
                  fontSize: "0.875rem",
                  fontWeight: 600,
                  color: "#f0fdf4",
                }}
              >
                {totalSpeakers} / 3
              </span>
            </div>
            <div
              style={{
                height: 5,
                borderRadius: 3,
                background: "rgba(255,255,255,0.05)",
                overflow: "hidden",
              }}
            >
              <motion.div
                style={{
                  height: "100%",
                  background: "linear-gradient(90deg, #16a34a, #22c55e)",
                  borderRadius: 3,
                }}
                initial={{ width: 0 }}
                animate={{
                  width: `${Math.min((totalSpeakers / 3) * 100, 100)}%`,
                }}
                transition={{ duration: 0.7, ease: "easeOut" }}
              />
            </div>
          </div>

          {/* Speaker pills */}
          {totalSpeakers > 0 ? (
            <div style={{ display: "flex", gap: 8 }}>
              {Array.from({ length: totalSpeakers }, (_, i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "4px 12px",
                    borderRadius: 9999,
                    background: "rgba(255,255,255,0.04)",
                    border: "1px solid rgba(255,255,255,0.07)",
                  }}
                >
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: "50%",
                      background: SPEAKER_COLORS[i % 3],
                    }}
                  />
                  <span style={{ fontSize: "0.75rem", color: "#7a9e87" }}>
                    Speaker {i}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p
              style={{
                fontSize: "0.8125rem",
                color: "#2d4a35",
                marginTop: 4,
              }}
            >
              {sessionId
                ? "Waiting for speakers…"
                : "Enter a session ID in the header to begin"}
            </p>
          )}
        </div>

        {/* Right column: 3 small metric cards */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <MetricCard
            label="Avg Speech Energy"
            value={avgEnergy > 0 ? avgEnergy.toFixed(2) : "—"}
            sub="normalised 0 – 1"
            accent={avgEnergy > 0.6}
          />
          <MetricCard
            label="Consensus Events"
            value={String(consensusCount || "0")}
            sub="mirroring coeff > 0.5"
          />
          <MetricCard
            label="Peak Influence"
            value={peakSpeaker}
            accent
          />
        </div>
      </div>

      {/* Row 2: hero chart + right column */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)",
          gap: 14,
          alignItems: "start",
        }}
      >
        {/* Hero area chart */}
        <ErrorBoundary>
          <SpeakerTimeline nodes={nodes} />
        </ErrorBoundary>

        {/* Right: dominance bar + 2 bottom metrics */}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <ErrorBoundary>
            <DominanceBar nodes={nodes} />
          </ErrorBoundary>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 10,
            }}
          >
            <MetricCard
              label="Avg Hesitation"
              value={avgHesitation > 0 ? avgHesitation.toFixed(2) : "—"}
            />
            <MetricCard
              label="Speech Rate"
              value={avgSpeechRate > 0 ? avgSpeechRate.toFixed(1) : "—"}
              sub="syl / sec"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Root App ──────────────────────────────────────────────────────────────────
export default function App() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [inputVal, setInputVal] = useState("");
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const { graph, connected, postMeeting, notes, kgraph } = useGraphSocket(sessionId);

  const [authChecked, setAuthChecked] = useState(!supabaseEnabled);
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    if (!supabaseEnabled) return;
    supabase!.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
      setAuthChecked(true);
    });
    const {
      data: { subscription },
    } = supabase!.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  if (!authChecked) {
    return <div style={{ minHeight: "100vh", background: "#080c09" }} />;
  }
  if (supabaseEnabled && !user) {
    return <Auth onAuthenticated={() => {}} />;
  }

  const nodes = Array.from(graph.nodes.values());
  const edges = Array.from(graph.edges.values());
  const stats = useStats(nodes);
  const activeLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? "Overview";

  return (
    <div
      style={{
        display: "flex",
        height: "100vh",
        background: "#080c09",
        color: "#f0fdf4",
        overflow: "hidden",
        fontFamily:
          "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      }}
    >
      {/* ── Sidebar ────────────────────────────────────────────────────────── */}
      <aside
        style={{
          width: 220,
          minWidth: 220,
          background: "#0a0e0b",
          borderRight: "1px solid rgba(255,255,255,0.05)",
          display: "flex",
          flexDirection: "column",
          padding: "24px 14px",
          gap: 0,
        }}
      >
        {/* Logo */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            paddingLeft: 6,
            marginBottom: 36,
          }}
        >
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: "50%",
              background:
                "radial-gradient(circle at 38% 38%, #22c55e 0%, #166534 65%, #0a2e15 100%)",
              boxShadow: "0 0 14px rgba(34,197,94,0.22)",
              flexShrink: 0,
            }}
          />
          <span
            style={{
              fontSize: "0.9375rem",
              fontWeight: 700,
              letterSpacing: "0.12em",
              color: "#f0fdf4",
            }}
          >
            HOLLER
          </span>
        </div>

        {/* Nav */}
        <nav style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "9px 12px",
                  borderRadius: 8,
                  border: "none",
                  borderLeft: `2px solid ${isActive ? "#22c55e" : "transparent"}`,
                  background: isActive
                    ? "rgba(34,197,94,0.07)"
                    : "transparent",
                  color: isActive ? "#22c55e" : "#4a6a55",
                  cursor: "pointer",
                  fontSize: "0.8125rem",
                  fontWeight: isActive ? 500 : 400,
                  textAlign: "left",
                  width: "100%",
                  transition: "color 0.15s, background 0.15s",
                  outline: "none",
                }}
              >
                <Icon />
                {label}
              </button>
            );
          })}
        </nav>

        {/* Session info at bottom of sidebar */}
        <div style={{ marginTop: "auto" }}>
          {sessionId ? (
            <div
              style={{
                padding: "12px 12px",
                borderRadius: 8,
                background: "rgba(34,197,94,0.04)",
                border: "1px solid rgba(34,197,94,0.1)",
              }}
            >
              <p
                style={{
                  fontSize: "0.7rem",
                  color: "#4a6a55",
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                  marginBottom: 5,
                }}
              >
                Session
              </p>
              <p
                style={{
                  fontSize: "0.7rem",
                  fontFamily: "monospace",
                  color: "#22c55e",
                  wordBreak: "break-all",
                  lineHeight: 1.5,
                }}
              >
                {sessionId}
              </p>
            </div>
          ) : (
            <div
              style={{
                padding: "10px 12px",
                borderRadius: 8,
                background: "rgba(255,255,255,0.02)",
                border: "1px solid rgba(255,255,255,0.05)",
              }}
            >
              <p
                style={{
                  fontSize: "0.7rem",
                  color: "#2d4a35",
                  lineHeight: 1.5,
                }}
              >
                No session active.
                <br />
                Connect via header.
              </p>
            </div>
          )}
        </div>
      </aside>

      {/* ── Main area ──────────────────────────────────────────────────────── */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          minWidth: 0,
        }}
      >
        {/* Header */}
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "11px 24px",
            borderBottom: "1px solid rgba(255,255,255,0.05)",
            background: "#080c09",
            flexShrink: 0,
          }}
        >
          {/* Breadcrumb */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 7,
              fontSize: "0.8125rem",
              color: "#4a6a55",
            }}
          >
            <span>Holler</span>
            <span style={{ color: "#2d4a35" }}>/</span>
            <span style={{ color: "#b6d4bf" }}>{activeLabel}</span>
          </div>

          {/* Right side controls */}
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {/* Live badge (when session active) */}
            {sessionId && (
              <AnimatePresence mode="wait">
                <motion.div
                  key={connected ? "live" : "conn"}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: "0.75rem",
                    padding: "4px 12px",
                    borderRadius: 9999,
                    background: connected
                      ? "rgba(34,197,94,0.07)"
                      : "rgba(255,255,255,0.03)",
                    border: `1px solid ${
                      connected
                        ? "rgba(34,197,94,0.18)"
                        : "rgba(255,255,255,0.07)"
                    }`,
                    color: connected ? "#22c55e" : "#4a6a55",
                  }}
                >
                  <motion.span
                    animate={
                      connected && !postMeeting
                        ? { opacity: [1, 0.2, 1] }
                        : { opacity: 1 }
                    }
                    transition={{ duration: 1.8, repeat: Infinity }}
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: "50%",
                      background: connected ? "#22c55e" : "#2d4a35",
                      display: "inline-block",
                      flexShrink: 0,
                    }}
                  />
                  {postMeeting
                    ? "Meeting Ended"
                    : connected
                    ? "Live"
                    : "Connecting…"}
                </motion.div>
              </AnimatePresence>
            )}

            {/* Connect / Disconnect */}
            {!sessionId ? (
              <form
                style={{ display: "flex", gap: 8, alignItems: "center" }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (inputVal.trim()) setSessionId(inputVal.trim());
                }}
              >
                <input
                  style={{
                    fontSize: "0.8125rem",
                    padding: "6px 13px",
                    borderRadius: 8,
                    border: "1px solid rgba(255,255,255,0.08)",
                    background: "rgba(255,255,255,0.03)",
                    color: "#f0fdf4",
                    outline: "none",
                    width: 170,
                  }}
                  placeholder="Session ID"
                  value={inputVal}
                  onChange={(e) => setInputVal(e.target.value)}
                />
                <button
                  type="submit"
                  style={{
                    padding: "6px 20px",
                    borderRadius: 9999,
                    border: "none",
                    background: "#22c55e",
                    color: "#040a06",
                    fontSize: "0.8125rem",
                    fontWeight: 600,
                    cursor: "pointer",
                    whiteSpace: "nowrap",
                  }}
                >
                  Connect Session
                </button>
              </form>
            ) : (
              <div style={{ display: "flex", gap: 8 }}>
                {supabaseEnabled && user && (
                  <button
                    onClick={() => supabase!.auth.signOut()}
                    style={{
                      fontSize: "0.75rem",
                      padding: "5px 12px",
                      borderRadius: 8,
                      border: "1px solid rgba(239,68,68,0.15)",
                      background: "rgba(239,68,68,0.05)",
                      color: "#fca5a5",
                      cursor: "pointer",
                    }}
                  >
                    Sign Out
                  </button>
                )}
                <button
                  onClick={() => {
                    setSessionId(null);
                    setInputVal("");
                  }}
                  style={{
                    fontSize: "0.75rem",
                    padding: "5px 14px",
                    borderRadius: 9999,
                    border: "1px solid rgba(255,255,255,0.08)",
                    background: "rgba(255,255,255,0.03)",
                    color: "#7a9e87",
                    cursor: "pointer",
                  }}
                >
                  Disconnect
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Content area */}
        <main
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "20px 24px 28px",
            position: "relative",
            minHeight: 0,
          }}
        >
          {/* Watermark */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
              overflow: "hidden",
              zIndex: 0,
            }}
          >
            <span
              style={{
                fontSize: "clamp(70px, 18vw, 220px)",
                fontWeight: 900,
                color: "rgba(34,197,94,0.022)",
                letterSpacing: "-0.025em",
                userSelect: "none",
                lineHeight: 1,
                whiteSpace: "nowrap",
              }}
            >
              HOLLER
            </span>
          </div>

          {/* Tab content */}
          <div style={{ position: "relative", zIndex: 1 }}>
            {/* OVERVIEW */}
            {activeTab === "overview" && (
              <OverviewContent
                nodes={nodes}
                edges={edges}
                stats={stats}
                sessionId={sessionId}
                connected={connected}
                postMeeting={postMeeting}
              />
            )}

            {/* LIVE CAPTURE */}
            {activeTab === "live" && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)",
                  gap: 14,
                }}
              >
                <ErrorBoundary>
                  <div
                    style={{
                      background: "#0d1510",
                      border: "1px solid rgba(255,255,255,0.05)",
                      borderRadius: 12,
                      overflow: "hidden",
                    }}
                  >
                    <ForceGraph nodes={nodes} edges={edges} />
                  </div>
                </ErrorBoundary>
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <ErrorBoundary>
                    <DominanceBar nodes={nodes} />
                  </ErrorBoundary>
                  <ErrorBoundary>
                    <InsightCards nodes={nodes} />
                  </ErrorBoundary>
                </div>
              </div>
            )}

            {/* ANALYTICS */}
            {activeTab === "analytics" && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)",
                  gap: 14,
                }}
              >
                <ErrorBoundary>
                  <SpeakerTimeline nodes={nodes} />
                </ErrorBoundary>
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <ErrorBoundary>
                    <DominanceBar nodes={nodes} />
                  </ErrorBoundary>
                  <ErrorBoundary>
                    <InsightCards nodes={nodes} />
                  </ErrorBoundary>
                </div>
              </div>
            )}

            {/* NOTES */}
            {activeTab === "notes" && (
              <ErrorBoundary>
                <MeetingNotes notes={notes} />
              </ErrorBoundary>
            )}

            {/* KNOWLEDGE */}
            {activeTab === "knowledge" && (
              <ErrorBoundary>
                <KnowledgeGraph nodes={kgraph.nodes} edges={kgraph.edges} />
              </ErrorBoundary>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
