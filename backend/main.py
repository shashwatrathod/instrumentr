from fastapi import FastAPI, UploadFile, File, BackgroundTasks, HTTPException
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
import os
import uuid
import shutil
from separator import separate_stems, get_stems

app = FastAPI(title="Stem Separation API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://frontend:3000",   # Docker internal network
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

UPLOAD_DIR = "uploads"
OUTPUT_DIR = "outputs"
os.makedirs(UPLOAD_DIR, exist_ok=True)
os.makedirs(OUTPUT_DIR, exist_ok=True)

# In-memory task status storage
tasks = {}


def _delete_file(path: str) -> None:
    """Remove a file, ignoring errors if it no longer exists."""
    try:
        os.remove(path)
    except FileNotFoundError:
        pass


def _cleanup_task_dir(task_id: str) -> None:
    """Remove the task output directory if it is empty."""
    task_dir = os.path.join(OUTPUT_DIR, task_id)
    try:
        os.rmdir(task_dir)  # only succeeds when the directory is empty
    except OSError:
        pass


def process_audio(task_id: str, file_path: str):
    tasks[task_id] = "processing"
    success, msg = separate_stems(file_path, OUTPUT_DIR, task_id)

    # The uploaded source file is no longer needed after processing.
    _delete_file(file_path)

    if success:
        tasks[task_id] = "completed"
    else:
        tasks[task_id] = "failed"
        print(f"Task {task_id} failed: {msg}")


@app.get("/")
def read_root():
    return {"message": "Welcome to the Stem Separation API"}


@app.get("/stems")
def list_stems():
    """Return the stem names produced by the currently configured Demucs model."""
    return {"stems": get_stems()}


@app.post("/upload")
async def upload_audio(background_tasks: BackgroundTasks, file: UploadFile = File(...)):
    task_id = str(uuid.uuid4())
    filename = file.filename.replace(" ", "_").replace("/", "_")
    file_path = os.path.join(UPLOAD_DIR, f"{task_id}_{filename}")

    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    tasks[task_id] = "queued"
    background_tasks.add_task(process_audio, task_id, file_path)

    return {"task_id": task_id, "status": "queued", "filename": filename}


@app.get("/status/{task_id}")
async def get_status(task_id: str):
    status = tasks.get(task_id)
    if not status:
        raise HTTPException(status_code=404, detail="Task not found")
    return {"task_id": task_id, "status": status}


@app.get("/download/{task_id}/{stem}")
async def download_stem(
    task_id: str, stem: str, background_tasks: BackgroundTasks
):
    # Demucs outputs to OUTPUT_DIR/<task_id>/<stem>.wav
    stem_file = os.path.join(OUTPUT_DIR, task_id, f"{stem}.wav")
    if not os.path.exists(stem_file):
        raise HTTPException(status_code=404, detail="Stem not found or still processing")

    # Delete the stem file after the response has been streamed, then try to
    # remove the now-possibly-empty task directory.
    background_tasks.add_task(_delete_file, stem_file)
    background_tasks.add_task(_cleanup_task_dir, task_id)

    return FileResponse(stem_file, media_type="audio/wav", filename=f"{stem}.wav")
