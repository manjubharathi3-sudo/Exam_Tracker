from datetime import datetime
from pathlib import Path
import sqlite3
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "smart_exam_journal.db"
FRONTEND_DIR = BASE_DIR.parent / "frontend"

app = FastAPI(title="Smart Exam Preparation Tracker API", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                subject TEXT NOT NULL,
                time TEXT NOT NULL,
                hours REAL NOT NULL DEFAULT 1.0,
                done INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS exams (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                exam_date TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS habits (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                done INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            """
        )

        # Seed default journal data only on first run
        if conn.execute("SELECT COUNT(*) FROM tasks").fetchone()[0] == 0:
            conn.executemany(
                "INSERT INTO tasks (title, subject, time, hours, done) VALUES (?, ?, ?, ?, ?)",
                [
                    ("Review Stereochemistry flashcards", "Organic Chemistry", "09:00 AM", 1.0, 1),
                    ("Complete 15 Taylor Series practice problems", "Calculus II", "11:00 AM", 1.5, 0),
                    ("Summarize Signal Transduction diagrams", "Cell Biology", "02:30 PM", 1.0, 0),
                    ("Timed 45-min Organic Chem mock quiz", "Organic Chemistry", "10:00 AM", 1.0, 0),
                    ("Revise Integration by Parts formula sheet", "Calculus II", "04:00 PM", 1.5, 1),
                ],
            )

        if conn.execute("SELECT COUNT(*) FROM exams").fetchone()[0] == 0:
            conn.executemany(
                "INSERT INTO exams (title, exam_date) VALUES (?, ?)",
                [
                    ("Organic Chemistry Midterm", "2026-12-22T10:32:00"),
                    ("Calculus II Exam", "2026-12-27T09:00:00"),
                    ("Cell Biology Practical", "2027-01-01T09:00:00"),
                ],
            )

        if conn.execute("SELECT COUNT(*) FROM habits").fetchone()[0] == 0:
            conn.executemany(
                "INSERT INTO habits (name, done) VALUES (?, ?)",
                [
                    ("Spaced Revision (30m)", 1),
                    ("Practice Tests & Past Papers", 0),
                    ("Active Textbook Reading", 1),
                    ("Note Preparation & Summaries", 0),
                ],
            )

        conn.execute("INSERT OR IGNORE INTO meta (key, value) VALUES ('hours_logged', '3.5')")
        conn.execute("INSERT OR IGNORE INTO meta (key, value) VALUES ('hours_target', '6.0')")
        conn.execute("INSERT OR IGNORE INTO meta (key, value) VALUES ('notes', '')")
        conn.commit()


@app.on_event("startup")
def on_startup() -> None:
    init_db()


class TaskCreate(BaseModel):
    title: str = Field(..., min_length=1)
    subject: str = Field(..., min_length=1)
    time: str = "05:30 PM"
    hours: float = Field(1.0, gt=0)


class TaskUpdate(BaseModel):
    done: Optional[bool] = None
    hours: Optional[float] = Field(None, ge=0)


class ExamCreate(BaseModel):
    title: str = Field(..., min_length=1)
    exam_date: str


class HabitUpdate(BaseModel):
    done: bool


class MetaUpdate(BaseModel):
    hours_logged: Optional[float] = Field(None, ge=0)
    hours_target: Optional[float] = Field(None, gt=0)
    notes: Optional[str] = None


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


@app.get("/dashboard")
def get_dashboard() -> dict:
    with get_conn() as conn:
        tasks = [dict(r) for r in conn.execute("SELECT * FROM tasks ORDER BY id ASC").fetchall()]
        exams = [dict(r) for r in conn.execute("SELECT * FROM exams ORDER BY exam_date ASC").fetchall()]
        habits = [dict(r) for r in conn.execute("SELECT * FROM habits ORDER BY id ASC").fetchall()]
        meta = {r["key"]: r["value"] for r in conn.execute("SELECT key, value FROM meta").fetchall()}

    for t in tasks:
        t["done"] = bool(t["done"])
    for h in habits:
        h["done"] = bool(h["done"])

    done_count = sum(1 for t in tasks if t["done"])
    pending_count = len(tasks) - done_count
    progress_pct = round((done_count / len(tasks)) * 100) if tasks else 0

    return {
        "kpis": {
            "progress_pct": progress_pct,
            "done": done_count,
            "pending": pending_count,
            "hours_logged": float(meta.get("hours_logged", "0")),
            "hours_target": float(meta.get("hours_target", "6")),
        },
        "tasks": tasks,
        "exams": exams,
        "habits": habits,
        "notes": meta.get("notes", ""),
    }


@app.post("/tasks", status_code=201)
def create_task(payload: TaskCreate) -> dict:
    with get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO tasks (title, subject, time, hours, done) VALUES (?, ?, ?, ?, 0)",
            (payload.title.strip(), payload.subject.strip(), payload.time.strip(), payload.hours),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM tasks WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {**dict(row), "done": bool(row["done"])}


@app.patch("/tasks/{task_id}")
def update_task(task_id: int, payload: TaskUpdate) -> dict:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Task not found")
        done = int(payload.done) if payload.done is not None else row["done"]
        hours = payload.hours if payload.hours is not None else row["hours"]
        conn.execute("UPDATE tasks SET done = ?, hours = ? WHERE id = ?", (done, hours, task_id))
        conn.commit()
        updated = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    return {**dict(updated), "done": bool(updated["done"])}


@app.delete("/tasks/{task_id}")
def delete_task(task_id: int) -> dict:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
        conn.commit()
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Task not found")
    return {"deleted": task_id}


@app.post("/exams", status_code=201)
def create_exam(payload: ExamCreate) -> dict:
    try:
        datetime.fromisoformat(payload.exam_date)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid ISO datetime for exam_date")
    with get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO exams (title, exam_date) VALUES (?, ?)",
            (payload.title.strip(), payload.exam_date),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM exams WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


@app.delete("/exams/{exam_id}")
def delete_exam(exam_id: int) -> dict:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM exams WHERE id = ?", (exam_id,))
        conn.commit()
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Exam not found")
    return {"deleted": exam_id}


@app.patch("/habits/{habit_id}")
def update_habit(habit_id: int, payload: HabitUpdate) -> dict:
    with get_conn() as conn:
        cur = conn.execute("UPDATE habits SET done = ? WHERE id = ?", (int(payload.done), habit_id))
        conn.commit()
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Habit not found")
    return {"id": habit_id, "done": payload.done}


@app.patch("/meta")
def update_meta(payload: MetaUpdate) -> dict:
    with get_conn() as conn:
        if payload.hours_logged is not None:
            conn.execute(
                "INSERT OR REPLACE INTO meta (key, value) VALUES ('hours_logged', ?)",
                (str(payload.hours_logged),),
            )
        if payload.hours_target is not None:
            conn.execute(
                "INSERT OR REPLACE INTO meta (key, value) VALUES ('hours_target', ?)",
                (str(payload.hours_target),),
            )
        if payload.notes is not None:
            conn.execute(
                "INSERT OR REPLACE INTO meta (key, value) VALUES ('notes', ?)",
                (payload.notes,),
            )
        conn.commit()
        rows = {r["key"]: r["value"] for r in conn.execute("SELECT key, value FROM meta").fetchall()}
    return rows


@app.get("/")
def serve_index() -> FileResponse:
    return FileResponse(FRONTEND_DIR / "index.html")


if FRONTEND_DIR.is_dir():
    app.mount("/", StaticFiles(directory=FRONTEND_DIR), name="frontend")