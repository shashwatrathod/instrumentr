import io
import os
import sys
import types
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient


# Allow importing local modules even if demucs isn't installed in test env.
demucs_module = types.ModuleType("demucs")
demucs_api_module = types.ModuleType("demucs.api")
demucs_api_module.Separator = object
demucs_api_module.save_audio = lambda *args, **kwargs: None
demucs_module.api = demucs_api_module
sys.modules.setdefault("demucs", demucs_module)
sys.modules.setdefault("demucs.api", demucs_api_module)

import main


@pytest.fixture(autouse=True)
def reset_tasks():
    main.tasks.clear()
    yield
    main.tasks.clear()


@pytest.fixture
def client():
    return TestClient(main.app)


def test_delete_file_calls_remove_for_existing_path():
    with patch("main.os.remove") as remove_mock:
        main._delete_file("/tmp/audio.wav")

    remove_mock.assert_called_once_with("/tmp/audio.wav")


def test_delete_file_swallows_filenotfounderror():
    with patch("main.os.remove", side_effect=FileNotFoundError):
        main._delete_file("/tmp/missing.wav")


def test_cleanup_task_dir_calls_rmdir():
    with patch("main.os.rmdir") as rmdir_mock:
        main._cleanup_task_dir("task-1")

    rmdir_mock.assert_called_once_with(os.path.join(main.OUTPUT_DIR, "task-1"))


def test_cleanup_task_dir_swallows_oserror():
    with patch("main.os.rmdir", side_effect=OSError):
        main._cleanup_task_dir("task-2")


def test_process_audio_marks_task_completed_and_deletes_upload():
    with patch("main.separate_stems", return_value=(True, "ok")) as separate_mock, patch(
        "main._delete_file"
    ) as delete_mock:
        main.process_audio("task-1", "/tmp/input.wav")

    assert main.tasks["task-1"] == "completed"
    separate_mock.assert_called_once_with("/tmp/input.wav", main.OUTPUT_DIR, "task-1")
    delete_mock.assert_called_once_with("/tmp/input.wav")


def test_process_audio_marks_task_failed_and_deletes_upload():
    with patch(
        "main.separate_stems", return_value=(False, "bad input")
    ) as separate_mock, patch("main._delete_file") as delete_mock:
        main.process_audio("task-2", "/tmp/input.wav")

    assert main.tasks["task-2"] == "failed"
    separate_mock.assert_called_once_with("/tmp/input.wav", main.OUTPUT_DIR, "task-2")
    delete_mock.assert_called_once_with("/tmp/input.wav")


def test_read_root_returns_welcome_message(client):
    response = client.get("/")

    assert response.status_code == 200
    assert response.json() == {"message": "Welcome to the Stem Separation API"}


def test_list_stems_returns_configured_stems(client):
    with patch("main.get_stems", return_value=["vocals", "drums"]):
        response = client.get("/stems")

    assert response.status_code == 200
    assert response.json() == {"stems": ["vocals", "drums"]}


def test_upload_audio_queues_task_and_returns_metadata(client, tmp_path, monkeypatch):
    monkeypatch.setattr(main, "UPLOAD_DIR", str(tmp_path))

    with patch("main.uuid.uuid4", return_value="task-123"), patch(
        "main.process_audio"
    ) as process_audio_mock:
        response = client.post(
            "/upload",
            files={"file": ("my song.wav", io.BytesIO(b"abc"), "audio/wav")},
        )

    assert response.status_code == 200
    assert response.json()["task_id"] == "task-123"
    assert response.json()["status"] == "queued"
    assert response.json()["filename"] == "my_song.wav"
    assert main.tasks["task-123"] == "queued"
    process_audio_mock.assert_called_once_with(
        "task-123", os.path.join(str(tmp_path), "task-123_my_song.wav")
    )


def test_upload_audio_sanitizes_spaces_and_slashes(client, tmp_path, monkeypatch):
    monkeypatch.setattr(main, "UPLOAD_DIR", str(tmp_path))

    with patch("main.uuid.uuid4", return_value="task-456"), patch("main.process_audio"):
        response = client.post(
            "/upload",
            files={
                "file": (
                    "folder/name with spaces.wav",
                    io.BytesIO(b"abc"),
                    "audio/wav",
                )
            },
        )

    assert response.status_code == 200
    assert response.json()["filename"] == "folder_name_with_spaces.wav"


def test_get_status_returns_existing_task_status(client):
    main.tasks["task-1"] = "processing"

    response = client.get("/status/task-1")

    assert response.status_code == 200
    assert response.json() == {"task_id": "task-1", "status": "processing"}


def test_get_status_returns_404_for_unknown_task(client):
    response = client.get("/status/missing-task")

    assert response.status_code == 404
    assert response.json()["detail"] == "Task not found"


def test_download_stem_returns_file_when_present(client, tmp_path, monkeypatch):
    monkeypatch.setattr(main, "OUTPUT_DIR", str(tmp_path))
    stem_dir = tmp_path / "task-1"
    stem_dir.mkdir(parents=True, exist_ok=True)
    stem_path = stem_dir / "vocals.wav"
    stem_path.write_bytes(b"wav-data")

    with patch("main._delete_file") as delete_mock, patch(
        "main._cleanup_task_dir"
    ) as cleanup_mock:
        response = client.get("/download/task-1/vocals")

    assert response.status_code == 200
    assert response.headers["content-type"] == "audio/wav"
    delete_mock.assert_called_once_with(str(stem_path))
    cleanup_mock.assert_called_once_with("task-1")


def test_download_stem_returns_404_when_missing(client, tmp_path, monkeypatch):
    monkeypatch.setattr(main, "OUTPUT_DIR", str(tmp_path))

    response = client.get("/download/task-1/missing")

    assert response.status_code == 404
    assert response.json()["detail"] == "Stem not found or still processing"
