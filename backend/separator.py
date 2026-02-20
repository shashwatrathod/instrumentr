"""
Stem separation using Demucs.

All behaviour is driven by environment variables so the same code runs on a
CPU-only laptop or a multi-GPU server without modification.

Environment variables (all optional):
    DEMUCS_MODEL    Model name.  Default: htdemucs
                    Common choices: htdemucs | htdemucs_ft | htdemucs_6s |
                                    mdx_extra | mdx_extra_q
    DEMUCS_DEVICE   Inference device.  Default: cpu
                    Choices: cpu | cuda | mps
    DEMUCS_SHIFTS   Random shifts applied during inference for better quality.
                    Higher = slower but more accurate.  Default: 1
    DEMUCS_OVERLAP  Overlap between consecutive segments (0–1).  Default: 0.25
    DEMUCS_JOBS     Parallel jobs (0 lets Demucs decide).  Default: 0
    DEMUCS_SEGMENT  Override segment length in seconds.  Default: (auto)
    DEMUCS_FLOAT32  Save output as 32-bit float WAV instead of 16-bit int.
                    Default: false
"""
import os
import subprocess
from pathlib import Path
from typing import List, Optional, Tuple

import numpy as np
import soundfile as sf
import torch
import torchaudio as ta

from demucs.apply import apply_model
from demucs.audio import AudioFile, convert_audio
from demucs.pretrained import get_model

# ---------------------------------------------------------------------------
# Configuration from environment
# ---------------------------------------------------------------------------

MODEL: str = os.environ.get("DEMUCS_MODEL", "htdemucs")
DEVICE: str = os.environ.get("DEMUCS_DEVICE", "cpu")
SHIFTS: int = int(os.environ.get("DEMUCS_SHIFTS", "1"))
OVERLAP: float = float(os.environ.get("DEMUCS_OVERLAP", "0.25"))
JOBS: int = int(os.environ.get("DEMUCS_JOBS", "0"))
FLOAT32: bool = os.environ.get("DEMUCS_FLOAT32", "false").lower() == "true"

_segment_raw = os.environ.get("DEMUCS_SEGMENT", "").strip()
SEGMENT: Optional[float] = float(_segment_raw) if _segment_raw else None

# ---------------------------------------------------------------------------
# Lazy singleton
# ---------------------------------------------------------------------------

_model = None


def _get_model():
    global _model
    if _model is None:
        print(
            f"Loading Demucs model '{MODEL}' on device='{DEVICE}' "
            f"(shifts={SHIFTS}, overlap={OVERLAP}, jobs={JOBS}, "
            f"segment={SEGMENT}, float32={FLOAT32})..."
        )
        _model = get_model(MODEL)
        _model.eval()
        print(f"Demucs model loaded. Stems: {_model.sources}")
    return _model


def _load_audio(path: Path, samplerate: int, channels: int) -> torch.Tensor:
    """Load audio via ffmpeg (AudioFile), falling back to torchaudio."""
    errors = {}
    wav = None

    try:
        wav = AudioFile(path).read(streams=0, samplerate=samplerate, channels=channels)
    except FileNotFoundError:
        errors["ffmpeg"] = "FFmpeg not found."
    except subprocess.CalledProcessError as e:
        errors["ffmpeg"] = str(e)

    if wav is None:
        try:
            wav_ta, sr = ta.load(str(path))
            wav = convert_audio(wav_ta, sr, samplerate, channels)
        except RuntimeError as e:
            errors["torchaudio"] = str(e)

    if wav is None:
        raise RuntimeError(f"Could not load {path}. Errors: {errors}")

    return wav


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _save_wav(source: torch.Tensor, path: Path, samplerate: int) -> None:
    """Write a (channels, samples) tensor to a WAV file via soundfile.

    Rescales the signal if the peak exceeds 1.0 to prevent clipping, matching
    the 'rescale' clip mode from demucs. Avoids torchaudio/torchcodec entirely.
    """
    wav = source.cpu().numpy()  # (channels, samples)
    peak = np.abs(wav).max()
    if peak > 1.0:
        wav = wav / peak
    wav = wav.T  # soundfile expects (samples, channels)
    subtype = "FLOAT" if FLOAT32 else "PCM_16"
    sf.write(str(path), wav, samplerate, subtype=subtype)


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


def get_stems() -> List[str]:
    """Return the list of stem names produced by the configured model."""
    return list(_get_model().sources)


def separate_stems(input_file: str, output_dir: str, task_id: str) -> Tuple[bool, str]:
    """
    Separate stems for *input_file* and write them to
    ``<output_dir>/<task_id>/<stem>.wav``.

    Returns (success, message).
    """
    out_path = Path(output_dir) / task_id
    out_path.mkdir(parents=True, exist_ok=True)

    try:
        print(f"Running Demucs on {input_file}...")
        model = _get_model()

        wav = _load_audio(Path(input_file), model.samplerate, model.audio_channels)

        # Normalize (mirrors demucs/separate.py)
        ref = wav.mean(0)
        wav -= ref.mean()
        wav /= ref.std()

        sources = apply_model(
            model,
            wav[None],
            device=DEVICE,
            shifts=SHIFTS,
            split=True,
            overlap=OVERLAP,
            progress=False,
            num_workers=JOBS,
            segment=SEGMENT,
        )[0]

        # Denormalize
        sources *= ref.std()
        sources += ref.mean()

        for source, name in zip(sources, model.sources):
            stem_file = out_path / f"{name}.wav"
            _save_wav(source, stem_file, model.samplerate)
            print(f"  Saved {stem_file}")

        print("Demucs separation complete.")
        return True, "Separation successful."
    except Exception as e:
        print(f"Demucs failed: {e}")
        return False, str(e)
