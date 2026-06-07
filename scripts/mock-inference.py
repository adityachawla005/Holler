"""
Mock Modal inference server — returns fake but realistic speaker segments.
Run: python3 scripts/mock-inference.py
Listens on :8000, drop-in replacement for the real Modal endpoint.
"""

import random
import math
import time
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
import uvicorn

app = FastAPI()

SPEAKERS = ["SPEAKER_00", "SPEAKER_01", "SPEAKER_02"]
EMBEDDING_DIM = 768

# Stable per-speaker base embeddings so mirroring coefficient is meaningful
_speaker_bases = {
    s: [random.gauss(0, 0.3) for _ in range(EMBEDDING_DIM)]
    for s in SPEAKERS
}

_call_count = 0


def fake_embedding(speaker: str, noise: float = 0.05) -> list[float]:
    base = _speaker_bases[speaker]
    return [v + random.gauss(0, noise) for v in base]


TRANSCRIPTS = [
    "I think we should move forward with the proposal",
    "What about the timeline concerns we discussed?",
    "That makes sense, let's align on this approach",
    "I'm not sure about the third option",
    "We need to decide by end of week",
    "Can someone take that as an action item?",
]


def fake_segment(speaker: str, start_ms: int, end_ms: int, phase: float) -> dict:
    # Vary features over time using sine waves so the dashboard has visible dynamics
    energy = 0.4 + 0.4 * abs(math.sin(phase + hash(speaker) % 10))
    hesitation = max(0.0, 0.2 + 0.3 * math.sin(phase * 0.7))
    pitch_var = 0.3 + 0.2 * math.cos(phase * 1.3)
    speech_rate = 3.0 + 2.0 * abs(math.sin(phase * 0.5))

    return {
        "speakerId": speaker,
        "startMs": start_ms,
        "endMs": end_ms,
        "embeddingMean": fake_embedding(speaker),
        "energyLevel": round(energy, 4),
        "pitchVariance": round(pitch_var, 4),
        "speechRate": round(speech_rate, 4),
        "hesitationScore": round(hesitation, 4),
        "transcript": random.choice(TRANSCRIPTS),
    }


@app.post("/infer")
async def infer(request: Request):
    global _call_count
    _call_count += 1

    session_id = request.headers.get("X-Session-Id", "unknown")
    start_ts = int(request.headers.get("X-Start-Ts", "0"))

    # Each 1s window: 1–2 speakers, overlapping turns
    phase = time.time() * 0.8
    num_speakers = random.choices([1, 2], weights=[0.3, 0.7])[0]
    active = random.sample(SPEAKERS[:3], k=num_speakers)

    segments = []
    cursor = start_ts
    for speaker in active:
        duration = random.randint(300, 800)
        segments.append(fake_segment(speaker, cursor, cursor + duration, phase))
        cursor += duration

    print(f"[mock] call={_call_count} session={session_id} speakers={active}")
    return JSONResponse({"sessionId": session_id, "segments": segments})


@app.get("/health")
def health():
    return {"ok": True, "calls": _call_count}


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8001, log_level="warning")
