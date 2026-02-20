# Intrumentr

Intrumentr is a full-stack web application that separates any audio track into its individual stems — **Vocals, Drums, Bass,** and **Other** — using [Demucs](https://github.com/facebookresearch/demucs) (Meta AI Research).

Upload a song, wait for AI-powered source separation to complete, then play, solo, mute, adjust volume, and download each stem independently through a polished browser-based multi-track player.

---

## Table of Contents

- [Intrumentr](#intrumentr)
  - [Table of Contents](#table-of-contents)
  - [Features](#features)
  - [Technical Architecture](#technical-architecture)
    - [System Overview](#system-overview)
    - [Backend](#backend)
    - [Frontend](#frontend)
    - [Data Flow](#data-flow)
  - [Local Setup](#local-setup)
    - [Prerequisites](#prerequisites)
    - [Environment Variables](#environment-variables)
    - [Running with Docker Compose (recommended)](#running-with-docker-compose-recommended)
    - [Running Manually (without Docker)](#running-manually-without-docker)
  - [Running Tests](#running-tests)
  - [API Reference](#api-reference)
  - [GPU Acceleration](#gpu-acceleration)
  - [Project Structure](#project-structure)

---

## Features

- **AI stem separation** — powered by Demucs `htdemucs` (4-stem) model at 44.1 kHz
- **Supported input formats** — MP3, WAV, FLAC, AIFF
- **Multi-track player** — synchronized playback, per-track solo/mute, volume control, waveform visualisation, and seek
- **Per-stem download** — download any separated stem as a 16-bit WAV
- **Configurable inference** — model, device (CPU / CUDA / MPS), shift count, overlap, and more via environment variables
- **Fully containerised** — single `docker compose up` spins up the entire stack

---

## Technical Architecture

### System Overview

```mermaid
graph TD
    Browser["🌐 Browser\nNext.js 16 frontend · port 3000\n──────────────────────\nUpload area · drag & drop\nMulti-track waveform player"]
    Backend["⚙️ FastAPI Backend · port 8000\n──────────────────────\nFile upload & task management\nBackground stem separation\nStem file serving & cleanup"]
    Demucs["🎵 Demucs\n──────────────────────\nLazy-loaded model singleton\nCPU / CUDA / MPS inference\nWrites per-stem WAV files"]

    Browser -- "REST / HTTP\n(JSON + WAV)" --> Backend
    Backend -- "Python API" --> Demucs
```

### Backend

- **Framework**: FastAPI, served by Uvicorn
- **Runtime**: Python 3.10 (Docker image: `python:3.10-slim`)
- **Key libraries**: `demucs`, `torch/torchaudio`, `python-multipart`, `uvicorn[standard]`
- **System dependency**: `ffmpeg` (installed in the Docker image for audio decoding via torchaudio)

**Core modules:**

| File                   | Responsibility                                                                                |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| `backend/main.py`      | FastAPI app, HTTP endpoints, in-memory task registry, background task scheduling              |
| `backend/separator.py` | Demucs wrapper — lazy-loaded model singleton, `separate_stems()` and `get_stems()` public API |

**Task lifecycle:**

```mermaid
stateDiagram-v2
    [*] --> queued : POST /upload
    queued --> processing : BackgroundTask starts
    processing --> completed : Demucs succeeds
    processing --> failed : Demucs error
    completed --> [*] : stems downloaded & deleted
    failed --> [*]
```

Uploaded source files are deleted immediately after Demucs finishes processing. Separated stem WAV files are deleted from disk as soon as each one is streamed to the client. The output directory for a task is removed once all its stems have been downloaded.

### Frontend

- **Framework**: Next.js 16 (App Router) with React 19 and TypeScript
- **Styling**: CSS Modules + inline styles (no UI framework)
- **Icons**: `lucide-react`
- **Build**: multi-stage Docker image (builder → standalone runner)

**Key components:**

| Component                         | Responsibility                                                                                     |
| --------------------------------- | -------------------------------------------------------------------------------------------------- |
| `app/page.tsx`                    | Root page — orchestrates upload flow, polls task status, passes stem URLs to the player            |
| `components/UploadArea.tsx`       | Drag-and-drop / click-to-browse file picker with validation                                        |
| `components/MultiTrackPlayer.tsx` | Synchronised multi-track audio player with transport controls, per-track solo/mute/volume/download |
| `components/WaveformCanvas.tsx`   | Canvas-based waveform visualisation with seek-on-click                                             |

The API base URL is injected at build time via the `NEXT_PUBLIC_API_URL` environment variable, defaulting to `http://localhost:8000`.

### Data Flow

```mermaid
sequenceDiagram
    actor User
    participant FE as Frontend (Next.js)
    participant BE as Backend (FastAPI)
    participant DM as Demucs
    participant FS as Filesystem

    User->>FE: Drop / select audio file
    FE->>BE: POST /upload (multipart)
    BE->>FS: Save to uploads/<task_id>_<file>
    BE-->>FE: { task_id, status: "queued" }

    loop Poll every 3 s
        FE->>BE: GET /status/{task_id}
        BE-->>FE: { status: "processing" }
    end

    BE->>DM: separate_stems(file_path)
    DM->>FS: Write outputs/<task_id>/{vocals,drums,bass,other}.wav
    BE->>FS: Delete uploaded source file
    DM-->>BE: success

    FE->>BE: GET /status/{task_id}
    BE-->>FE: { status: "completed" }

    FE->>User: Show multi-track player

    loop For each stem
        User->>FE: Play / Download stem
        FE->>BE: GET /download/{task_id}/{stem}
        BE-->>FE: Stream stem WAV
        BE->>FS: Delete stem file
    end

    BE->>FS: Remove empty task output directory
```

---

## Local Setup

### Prerequisites

| Tool           | Version     | Notes                                   |
| -------------- | ----------- | --------------------------------------- |
| Docker         | 24+         | Required for the Docker Compose path    |
| Docker Compose | v2 (plugin) | Bundled with Docker Desktop             |
| Node.js        | 20 LTS      | Required for manual frontend setup only |
| Python         | 3.10+       | Required for manual backend setup only  |
| ffmpeg         | any recent  | Required for manual backend setup only  |

### Environment Variables

Copy the example environment file and adjust as needed:

```bash
cp .env.example .env
```

All variables are optional and have sensible defaults:

| Variable         | Default    | Description                                                                                 |
| ---------------- | ---------- | ------------------------------------------------------------------------------------------- |
| `DEMUCS_MODEL`   | `htdemucs` | Demucs model. Options: `htdemucs`, `htdemucs_ft`, `htdemucs_6s`, `mdx_extra`, `mdx_extra_q` |
| `DEMUCS_DEVICE`  | `cpu`      | Inference device: `cpu`, `cuda`, or `mps`                                                   |
| `DEMUCS_SHIFTS`  | `1`        | Random shifts for higher quality (higher = slower)                                          |
| `DEMUCS_OVERLAP` | `0.25`     | Overlap between segments (`0`–`1`)                                                          |
| `DEMUCS_JOBS`    | `0`        | Parallel jobs (`0` = let Demucs decide)                                                     |
| `DEMUCS_SEGMENT` | _(auto)_   | Override segment length in seconds                                                          |
| `DEMUCS_FLOAT32` | `false`    | Save stems as 32-bit float WAV instead of 16-bit int                                        |

### Running with Docker Compose (recommended)

```bash
# 1. Clone the repository
git clone <repo-url>
cd intrumentr

# 2. Configure environment
cp .env.example .env
# Edit .env if you want to change the model or device

# 3. Build and start all services
docker compose up --build
```

Once running:

| Service            | URL                        |
| ------------------ | -------------------------- |
| Frontend           | http://localhost:3000      |
| Backend API        | http://localhost:8000      |
| API docs (Swagger) | http://localhost:8000/docs |

To stop and remove containers:

```bash
docker compose down
```

Uploaded and processed audio files are persisted in `backend/uploads/` and `backend/outputs/` via Docker volume mounts, so they survive container restarts. These directories are safe to delete manually to free disk space.

### Running Manually (without Docker)

**Backend**

```bash
# Install ffmpeg (macOS)
brew install ffmpeg

# Create and activate a virtual environment
cd backend
python -m venv .venv
source .venv/bin/activate

# Install Python dependencies
pip install -r requirements.txt

# Start the API server
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

The first request that triggers separation will download the Demucs model weights (~80–200 MB depending on the model) automatically.

**Frontend**

In a separate terminal:

```bash
cd frontend
npm install

# Point the frontend at the local backend
NEXT_PUBLIC_API_URL=http://localhost:8000 npm run dev
```

Open http://localhost:3000 in your browser.

---

## Running Tests

The backend test suite uses `pytest` and mocks out Demucs so no GPU or model weights are needed.

**Via Docker Compose:**

```bash
docker compose --profile test run --rm backend-tests
```

**Manually:**

```bash
cd backend
source .venv/bin/activate
pytest -q
```

---

## API Reference

| Method | Endpoint                     | Description                                                           |
| ------ | ---------------------------- | --------------------------------------------------------------------- |
| `GET`  | `/`                          | Health check                                                          |
| `GET`  | `/stems`                     | Returns the stem names for the configured model                       |
| `POST` | `/upload`                    | Upload an audio file; returns `task_id` and initial status `"queued"` |
| `GET`  | `/status/{task_id}`          | Poll task status: `queued` → `processing` → `completed` \| `failed`   |
| `GET`  | `/download/{task_id}/{stem}` | Stream a separated stem WAV; file is deleted after streaming          |

Interactive API docs are available at http://localhost:8000/docs when the backend is running.

---

## GPU Acceleration

To run inference on an NVIDIA GPU, set `DEMUCS_DEVICE=cuda` in `.env` and uncomment the `deploy` block in `docker-compose.yml`:

```yaml
deploy:
  resources:
    reservations:
      devices:
        - driver: nvidia
          count: all
          capabilities: [gpu]
```

This requires the [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/) to be installed on the host.

For Apple Silicon (MPS), run the backend manually (without Docker) and set `DEMUCS_DEVICE=mps` in your environment.

---

## Project Structure

```
intrumentr/
├── docker-compose.yml          # Orchestrates backend + frontend services
├── .env.example                # Environment variable template
│
├── backend/
│   ├── Dockerfile              # python:3.10-slim + ffmpeg + pip deps
│   ├── requirements.txt        # Python dependencies
│   ├── main.py                 # FastAPI app & REST endpoints
│   ├── separator.py            # Demucs integration & configuration
│   ├── uploads/                # Temporary upload directory (gitignored)
│   ├── outputs/                # Separated stem files (gitignored)
│   └── tests/
│       ├── test_main.py        # API endpoint tests
│       └── test_separator.py   # Demucs separation logic tests
│
└── frontend/
    ├── Dockerfile              # Multi-stage Node 20 build
    ├── package.json
    ├── app/
    │   ├── layout.tsx          # Root layout & global styles
    │   └── page.tsx            # Main page — upload & player orchestration
    └── components/
        ├── UploadArea.tsx      # Drag-and-drop file picker
        ├── MultiTrackPlayer.tsx # Synchronized multi-track audio player
        └── WaveformCanvas.tsx  # Canvas waveform visualisation
```
