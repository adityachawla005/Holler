"""
Modal GPU inference service — wav2vec 2.0 embeddings + pyannote diarization.
Deploy: modal deploy modal/inference.py
"""

import io
import os
import modal
import numpy as np
from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import JSONResponse

app_modal = modal.App("holler-inference")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install_from_requirements("modal/requirements.txt")
    .pip_install(
        "pydub==0.25.1",
        "onnxruntime-gpu==1.18.0",
        "onnxruntime==1.18.0",
    )
    .apt_install("ffmpeg")
    .env({"HF_HUB_ENABLE_HF_TRANSFER": "1"})
)

# Models are loaded once per container — warm containers reuse them
with image.imports():
    import torch
    import torchaudio
    from transformers import Wav2Vec2Model, Wav2Vec2Processor
    from pyannote.audio import Pipeline
    from pydub import AudioSegment
    from pydub.silence import strip_silence
    import onnxruntime as ort

SAMPLE_RATE = 16_000
CHUNK_MS = 200
CHUNK_FRAMES = SAMPLE_RATE * CHUNK_MS // 1000  # 3200
ONNX_PATH = "/tmp/wav2vec2.onnx"
SILENCE_THRESH_DB = -40.0
MAX_SILENCE_MS = 300


def preprocess_audio(pcm_bytes: bytes) -> np.ndarray:
    """
    PyDub preprocessing pipeline:
    1. Load raw Int16LE bytes as AudioSegment
    2. Normalize to -20 dBFS
    3. Resample to 16kHz if needed
    4. Strip leading/trailing silence longer than 300ms
    5. Return float32 numpy array
    """
    # Load raw Int16LE mono audio into PyDub
    seg = AudioSegment(
        data=pcm_bytes,
        sample_width=2,       # Int16 = 2 bytes
        frame_rate=SAMPLE_RATE,
        channels=1,
    )

    # Normalize to -20 dBFS
    target_dBFS = -20.0
    change_in_dBFS = target_dBFS - seg.dBFS
    if seg.dBFS != float("-inf"):
        seg = seg.apply_gain(change_in_dBFS)

    # Resample to 16kHz if sample rate differs
    if seg.frame_rate != SAMPLE_RATE:
        seg = seg.set_frame_rate(SAMPLE_RATE)

    # Strip leading/trailing silence longer than 300ms
    # chunk_size controls resolution, silence_thresh is -40dBFS
    seg = strip_silence(
        seg,
        silence_len=MAX_SILENCE_MS,
        silence_thresh=SILENCE_THRESH_DB,
        padding=50,
    )

    # Export back to raw Int16LE bytes and convert to float32
    raw = seg.raw_data
    if len(raw) == 0:
        # If everything was silence, return zeros
        return np.zeros(CHUNK_FRAMES, dtype=np.float32)

    pcm_np = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    return pcm_np


@app_modal.cls(
    image=image,
    gpu="T4",
    secrets=[modal.Secret.from_name("holler-hf-token")],
    # Keep 1 warm container — avoids cold start on back-to-back meetings
    min_containers=1,
    max_containers=5,
)
class InferenceWorker:
    @modal.enter()
    def load_models(self):
        hf_token = os.environ.get("HF_TOKEN", "")

        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

        self.processor = Wav2Vec2Processor.from_pretrained(
            "facebook/wav2vec2-base", token=hf_token
        )
        self.model = Wav2Vec2Model.from_pretrained(
            "facebook/wav2vec2-base", token=hf_token
        ).to(self.device)
        self.model.eval()

        # pyannote/speaker-diarization-3.1 requires accepting HuggingFace terms
        self.diarizer = Pipeline.from_pretrained(
            "pyannote/speaker-diarization-3.1", use_auth_token=hf_token
        ).to(self.device)

        # Try to load ONNX session for faster inference
        self.onnx_session = None
        if os.path.exists(ONNX_PATH):
            try:
                providers = ["CUDAExecutionProvider", "CPUExecutionProvider"]
                self.onnx_session = ort.InferenceSession(ONNX_PATH, providers=providers)
                print(f"[inference] ONNX session loaded from {ONNX_PATH}")
            except Exception as e:
                print(f"[inference] ONNX load failed, falling back to torch: {e}")
                self.onnx_session = None

    def _run_wav2vec(self, inputs) -> np.ndarray:
        """Run wav2vec inference via ONNX if available, otherwise torch."""
        if self.onnx_session is not None:
            try:
                input_values = inputs["input_values"].cpu().numpy()
                attention_mask = inputs.get("attention_mask")
                ort_inputs = {"input_values": input_values}
                if attention_mask is not None:
                    ort_inputs["attention_mask"] = attention_mask.cpu().numpy()
                ort_outputs = self.onnx_session.run(None, ort_inputs)
                # ort_outputs[0] is last_hidden_state: (1, T', 768)
                return ort_outputs[0].squeeze(0)  # (T', 768)
            except Exception as e:
                print(f"[inference] ONNX run failed, falling back to torch: {e}")

        # Fallback: torch inference
        with torch.no_grad():
            hidden = self.model(**inputs).last_hidden_state  # (1, T', 768)
        return hidden.squeeze(0).cpu().numpy()

    @modal.method()
    def infer(self, pcm_bytes: bytes, session_id: str, start_ts: int) -> dict:
        """
        pcm_bytes: raw Int16LE, 16kHz mono
        Returns segments with speaker ID, timing, wav2vec embedding mean, and features.
        """
        # --- PyDub preprocessing ---
        pcm_np = preprocess_audio(pcm_bytes)

        waveform = torch.from_numpy(pcm_np).unsqueeze(0)  # (1, T)

        # --- wav2vec embeddings (ONNX-accelerated if available) ---
        inputs = self.processor(
            pcm_np, sampling_rate=SAMPLE_RATE, return_tensors="pt", padding=True
        ).to(self.device)

        embeddings = self._run_wav2vec(inputs)  # (T', 768)

        # --- pyannote diarization ---
        audio_in_memory = {"waveform": waveform, "sample_rate": SAMPLE_RATE}
        diarization = self.diarizer(audio_in_memory)

        segments = []
        for turn, _, speaker in diarization.itertracks(yield_label=True):
            start_frame = int(turn.start * SAMPLE_RATE)
            end_frame = int(turn.end * SAMPLE_RATE)
            seg_pcm = pcm_np[start_frame:end_frame]

            # Map audio frame → embedding frame (wav2vec downsamples ~320x)
            emb_start = start_frame // 320
            emb_end = max(emb_start + 1, end_frame // 320)
            seg_embeddings = embeddings[emb_start:emb_end]
            emb_mean = seg_embeddings.mean(axis=0).tolist() if len(seg_embeddings) > 0 else [0.0] * 768

            segments.append({
                "speakerId": speaker,
                "startMs": start_ts + int(turn.start * 1000),
                "endMs": start_ts + int(turn.end * 1000),
                "embeddingMean": emb_mean,
                **extract_features(seg_pcm, seg_embeddings),
            })

        return {"sessionId": session_id, "segments": segments}


@app_modal.cls(
    image=image,
    gpu="T4",
    secrets=[modal.Secret.from_name("holler-hf-token")],
)
class OnnxExporter:
    @modal.enter()
    def load_models(self):
        hf_token = os.environ.get("HF_TOKEN", "")
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.processor = Wav2Vec2Processor.from_pretrained(
            "facebook/wav2vec2-base", token=hf_token
        )
        self.model = Wav2Vec2Model.from_pretrained(
            "facebook/wav2vec2-base", token=hf_token
        ).to(self.device)
        self.model.eval()

    @modal.method()
    def export_onnx(self) -> str:
        """
        Export wav2vec2 model to ONNX format at /tmp/wav2vec2.onnx.
        Returns the path of the exported file.
        """
        # Create a dummy input for tracing
        dummy_input_values = torch.zeros(1, SAMPLE_RATE, dtype=torch.float32).to(self.device)

        # Prepare inputs dict matching model signature
        dummy_inputs = {
            "input_values": dummy_input_values,
        }

        torch.onnx.export(
            self.model,
            (dummy_input_values,),
            ONNX_PATH,
            export_params=True,
            opset_version=14,
            do_constant_folding=True,
            input_names=["input_values"],
            output_names=["last_hidden_state"],
            dynamic_axes={
                "input_values": {0: "batch_size", 1: "sequence_length"},
                "last_hidden_state": {0: "batch_size", 1: "sequence_length"},
            },
        )

        print(f"[export_onnx] Exported wav2vec2 to {ONNX_PATH}")
        return ONNX_PATH


@app_modal.function(image=image)
def export_onnx():
    """Standalone Modal function to export wav2vec2 to ONNX."""
    exporter = OnnxExporter()
    path = exporter.export_onnx.remote()
    print(f"[export_onnx] Done: {path}")
    return path


def extract_features(pcm: np.ndarray, embeddings: np.ndarray) -> dict:
    if len(pcm) == 0:
        return {
            "energyLevel": 0.0,
            "pitchVariance": 0.0,
            "speechRate": 0.0,
            "hesitationScore": 0.0,
        }

    rms = float(np.sqrt(np.mean(pcm ** 2)))
    energy_level = min(1.0, rms / 0.1)

    # Pitch variance via zero-crossing rate as a proxy
    signs = np.sign(pcm)
    zcr = float(np.sum(np.abs(np.diff(signs))) / (2 * len(pcm)))
    pitch_variance = min(1.0, zcr * 20)

    # Speech rate: energy envelope peaks as syllable proxy
    frame_size = SAMPLE_RATE // 10  # 100ms frames
    frames = [pcm[i : i + frame_size] for i in range(0, len(pcm) - frame_size, frame_size)]
    energies = [np.sqrt(np.mean(f ** 2)) for f in frames if len(f) == frame_size]
    threshold = np.mean(energies) * 0.5 if energies else 0
    peaks = sum(1 for i in range(1, len(energies) - 1)
                if energies[i] > threshold and energies[i] > energies[i - 1] and energies[i] > energies[i + 1])
    duration_s = len(pcm) / SAMPLE_RATE
    speech_rate = peaks / duration_s if duration_s > 0 else 0.0

    # Hesitation: low-energy plateaus within speech (pauses mid-utterance)
    if embeddings.shape[0] > 1:
        frame_energies = np.linalg.norm(embeddings, axis=1)
        normalized = (frame_energies - frame_energies.min()) / (frame_energies.ptp() + 1e-9)
        hesitation_score = float(np.mean(normalized < 0.2))
    else:
        hesitation_score = 0.0

    return {
        "energyLevel": round(energy_level, 4),
        "pitchVariance": round(pitch_variance, 4),
        "speechRate": round(speech_rate, 4),
        "hesitationScore": round(hesitation_score, 4),
    }


# FastAPI web endpoint wrapping the Modal class
web_app = FastAPI()
worker = InferenceWorker()


@web_app.post("/infer")
async def infer_endpoint(request: Request):
    session_id = request.headers.get("X-Session-Id", "")
    start_ts = int(request.headers.get("X-Start-Ts", "0"))
    pcm_bytes = await request.body()

    if not pcm_bytes:
        raise HTTPException(status_code=400, detail="Empty audio payload")

    result = worker.infer.remote(pcm_bytes, session_id, start_ts)
    return JSONResponse(content=result)


@app_modal.function(image=image)
@modal.asgi_app()
def fastapi_app():
    return web_app
