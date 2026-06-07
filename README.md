# Holler

**Acoustic meeting intelligence for Google Meet.**

Holler listens to the *sound* of a meeting — not the words — and turns it into a live, interactive picture of who is driving the conversation, where energy is collapsing, and when the room reaches consensus. It captures tab audio from Google Meet, runs GPU speaker diarization and acoustic feature extraction, and streams a real-time knowledge graph to a dashboard.

There is **no speech-to-text**. Everything is derived from acoustic signals: energy, pitch variance, speech rate, hesitation, and vocal mirroring between speakers.

---

## What it does

- **Captures** Google Meet tab audio via a Chrome (MV3) extension and streams 16kHz mono PCM to the server over WebSocket.
- **Diarizes & analyzes** audio on Modal GPUs using `pyannote/speaker-diarization-3.1` for "who spoke when" and `wav2vec2-base` embeddings for acoustic features.
- **Builds a live graph** of speakers, time windows, and influence edges, broadcasting incremental diffs to the dashboard over Socket.io every 500ms.
- **Generates insights** at meeting end — influence peaks, engagement collapse, consensus formation, and abandoned topics.
- **Produces minutes (MoM)** and a knowledge graph of decisions, actions, and topics, triggered by acoustic cues rather than transcription.

### Acoustic features extracted

| Feature | Meaning |
| --- | --- |
| `energyLevel` | RMS loudness, normalized 0–1 |
| `pitchVariance` | Zero-crossing-rate proxy for pitch movement |
| `speechRate` | Energy-envelope syllable estimate (syllables/sec) |
| `hesitationScore` | Fraction of low-energy plateaus mid-utterance (0–1) |
| `mirroringCoeff` | Cosine-similarity shift toward the previous speaker — a proxy for influence/rapport |

---

## Architecture

```
┌──────────────────┐   PCM over WS    ┌────────────────────┐   HTTP    ┌──────────────────┐
│  Chrome Extension │ ───────────────▶ │   Fastify Server    │ ────────▶ │   Modal (GPU)     │
│  (Google Meet)    │                  │  ingest · graph ·   │           │  wav2vec2 +       │
│  tabCapture       │ ◀─ Socket.io ──  │  insights · MoM     │ ◀──────── │  pyannote diariz. │
└──────────────────┘   (to dashboard) └─────────┬──────────┘  segments  └──────────────────┘
                                                 │
                  Socket.io diffs / notes / kgraph│
                                                 ▼
                                       ┌────────────────────┐
                                       │  React Dashboard    │
                                       │  D3 graph · timeline│
                                       │  insights · notes   │
                                       └────────────────────┘
```

### Components

- **`extension/`** — Chrome Manifest V3 extension. A content script (`meet-detector`) detects an active Meet call, the service worker creates a session and starts capture, and an audio worklet streams Int16LE PCM frames to the server.
- **`server/`** — Fastify + TypeScript backend. Handles WebSocket audio ingestion, batches ~1s windows, calls Modal for inference, maintains the in-memory graph engine, runs insight detectors, generates minutes, and broadcasts to the dashboard via Socket.io. Optional Redis (replay/state), Neo4j (graph persistence), Cloudflare R2 (raw audio archive), and Supabase (auth).
- **`modal/`** — Python GPU inference service deployed on [Modal](https://modal.com). Preprocesses audio (PyDub), runs wav2vec2 embeddings (ONNX-accelerated when available) and pyannote diarization, and returns per-speaker segments with acoustic features.
- **`dashboard/`** — React + Vite + Tailwind front end. Renders the live force-directed knowledge graph (D3), speaker timeline, dominance bar, insight cards, and meeting notes.

### Tech stack

- **Frontend / Extension:** TypeScript, React 18, Vite, Tailwind, D3, Recharts, Framer Motion, esbuild
- **Backend:** Node.js, Fastify, `@fastify/websocket`, Socket.io, ioredis, neo4j-driver, Zod
- **Inference:** Python 3.11, Modal, PyTorch, Transformers (wav2vec2), pyannote.audio, ONNX Runtime, PyDub
- **Infra:** Docker Compose, Redis, Fly.io (`fly.toml` for server & dashboard), Cloudflare R2, Supabase

---

## Getting started

### Prerequisites

- Node.js 20+
- Docker (for Redis, or run Redis locally)
- A [Modal](https://modal.com) account with a Hugging Face token (for the GPU inference service)
- Google Chrome (for the extension)

### 1. Install

```bash
npm install   # installs all workspaces (extension, server, dashboard)
```

### 2. Configure environment

```bash
cp server/.env.example server/.env
cp dashboard/.env.example dashboard/.env
```

Edit `server/.env` and set at least `MODAL_ENDPOINT` (and `MODAL_TOKEN` if your endpoint is protected). Neo4j, Supabase, and R2 are **optional** — leave them unset to disable those features. With Supabase unset, auth is bypassed for local development.

### 3. Deploy the Modal inference service

```bash
# Create the HF token secret Modal expects
modal secret create holler-hf-token HF_TOKEN=hf_xxx

# Deploy the inference endpoint
modal deploy modal/inference.py
```

Copy the resulting `*.modal.run` URL into `MODAL_ENDPOINT`. The pyannote model requires accepting its terms on Hugging Face.

> For local development without GPUs, `scripts/mock-inference.py` provides a stand-in inference server.

### 4. Run the server + dashboard

With Docker Compose (brings up Redis, server, and dashboard):

```bash
docker compose up
```

Or run locally (requires Redis on `:6379`):

```bash
npm run dev   # runs server (:3001 / :3002) and dashboard (:5173) together
```

- Server API: http://localhost:3001
- Socket.io (dashboard stream): :3002
- Dashboard: http://localhost:5173

### 5. Load the Chrome extension

```bash
npm run build -w extension
```

Then in Chrome → `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select the `extension/` directory. Join a Google Meet call and Holler will auto-detect it and begin streaming.

---

## How it works

1. The extension captures Meet tab audio and streams binary PCM frames (8-byte header: sequence + timestamp, then Int16LE samples) to `ws://server/ws/audio/:sessionId`.
2. The server buffers ~1 second of audio and POSTs it to the Modal `/infer` endpoint.
3. Modal runs diarization + wav2vec2 and returns speaker segments with acoustic features.
4. The graph engine upserts speaker and 5-second time-window nodes, draws weighted influence/mirroring edges, and flushes batched diffs to the dashboard every 500ms.
5. Acoustic triggers (energy peaks, consensus, hesitation, dropout) emit meeting notes and grow the knowledge graph in real time.
6. On `POST /sessions/:id/end`, four detectors run over the full graph, results persist to Neo4j and R2 (if configured), and a final `meeting:ended` payload is broadcast.

### Key API endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Liveness check |
| `POST` | `/sessions` | Create a session for a meeting code |
| `GET` | `/sessions/:id` | Fetch session metadata |
| `POST` | `/sessions/:id/end` | End session, run insights, return summary |
| `WS` | `/ws/audio/:id` | Stream PCM audio for a session |

---

## Project layout

```
extension/   Chrome MV3 extension — Meet detection + audio capture
server/      Fastify backend — ingestion, graph engine, insights, MoM
modal/       Python GPU inference — wav2vec2 + pyannote diarization
dashboard/   React + D3 dashboard — live graph & insight visualizations
scripts/     Dev helpers (mock inference, stream test)
```

---

## License

No license file is currently included. Add one before publishing or distributing.
```