import sys
import types
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
import torch

# Stub demucs submodules so separator can be imported without the actual package.
_demucs_stub = types.ModuleType("demucs")
_demucs_pretrained_stub = types.ModuleType("demucs.pretrained")
_demucs_apply_stub = types.ModuleType("demucs.apply")
_demucs_audio_stub = types.ModuleType("demucs.audio")
_torchaudio_stub = types.ModuleType("torchaudio")
_soundfile_stub = types.ModuleType("soundfile")

_demucs_pretrained_stub.get_model = MagicMock()
_demucs_apply_stub.apply_model = MagicMock()
_demucs_audio_stub.AudioFile = MagicMock()
_demucs_audio_stub.convert_audio = MagicMock()
_soundfile_stub.write = MagicMock()

sys.modules.setdefault("demucs", _demucs_stub)
sys.modules.setdefault("demucs.pretrained", _demucs_pretrained_stub)
sys.modules.setdefault("demucs.apply", _demucs_apply_stub)
sys.modules.setdefault("demucs.audio", _demucs_audio_stub)
sys.modules.setdefault("torchaudio", _torchaudio_stub)
sys.modules.setdefault("soundfile", _soundfile_stub)

import separator


def _mock_model(sources=None, samplerate=44100, audio_channels=2):
    mock = MagicMock()
    mock.sources = sources or ["vocals", "drums"]
    mock.samplerate = samplerate
    mock.audio_channels = audio_channels
    return mock


@pytest.fixture(autouse=True)
def reset_model_singleton():
    separator._model = None
    yield
    separator._model = None


def test_get_model_initializes_singleton_once():
    mock_model = _mock_model()

    with patch("separator.get_model", return_value=mock_model) as get_model_mock:
        first = separator._get_model()
        second = separator._get_model()

    assert first is second
    get_model_mock.assert_called_once()


def test_get_stems_returns_model_sources():
    mock_model = _mock_model(sources=["vocals", "bass", "drums", "other"])

    with patch("separator._get_model", return_value=mock_model):
        stems = separator.get_stems()

    assert stems == ["vocals", "bass", "drums", "other"]


def test_separate_stems_success(tmp_path):
    sources_list = ["vocals", "drums"]
    mock_model = _mock_model(sources=sources_list, samplerate=48000, audio_channels=2)

    # Real tensors so the normalize/denormalize arithmetic doesn't raise.
    wav = torch.rand(2, 1024)
    # apply_model output shape: (batch=1, stems=2, channels=2, samples=1024)
    apply_out = torch.rand(1, 2, 2, 1024)

    with patch("separator._get_model", return_value=mock_model), \
         patch("separator._load_audio", return_value=wav), \
         patch("separator.apply_model", return_value=apply_out), \
         patch("separator._save_wav") as save_wav_mock:
        ok, msg = separator.separate_stems("input.wav", str(tmp_path), "task-1")

    assert ok is True
    assert msg == "Separation successful."
    assert (tmp_path / "task-1").is_dir()
    assert save_wav_mock.call_count == 2

    saved_paths = [c.args[1] for c in save_wav_mock.call_args_list]
    assert tmp_path / "task-1" / "vocals.wav" in saved_paths
    assert tmp_path / "task-1" / "drums.wav" in saved_paths


def test_separate_stems_failure_returns_error(tmp_path):
    mock_model = _mock_model()

    with patch("separator._get_model", return_value=mock_model), \
         patch("separator._load_audio", side_effect=RuntimeError("demucs exploded")):
        ok, msg = separator.separate_stems("input.wav", str(tmp_path), "task-2")

    assert ok is False
    assert "demucs exploded" in msg
    assert (tmp_path / "task-2").is_dir()
