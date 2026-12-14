"""Durable queue for the API and the single video-processing worker."""

from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import sqlite3
from uuid import uuid4


VIDEO_BYTES = 64 * 1024**2
TRACK_BYTES = 4 * 1024**2
MAX_SECONDS = 30
FORMATS = {'.mp4': 'mov', '.mov': 'mov', '.avi': 'avi', '.mkv': 'matroska', '.webm': 'matroska'}


class QueueFull(Exception):
    pass


class TripQueue:
    def __init__(self, root):
        self.root = Path(root)

    @contextmanager
    def database(self):
        connection = sqlite3.connect(self.root / 'trips.sqlite', timeout=8)
        connection.row_factory = sqlite3.Row
        try:
            with connection:
                connection.execute("""
                    CREATE TABLE IF NOT EXISTS jobs (
                        id TEXT PRIMARY KEY, name TEXT NOT NULL, ext TEXT NOT NULL,
                        video_start TEXT, created_at TEXT NOT NULL, status TEXT NOT NULL,
                        message TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT '[]',
                        attempts INTEGER NOT NULL DEFAULT 0
                    )
                """)
                yield connection
        finally:
            connection.close()

    @staticmethod
    def public(row):
        return {key: row[key] for key in ('id', 'name', 'created_at', 'status', 'message')} | {
            'defect_ids': json.loads(row['result']),
        }

    def list(self):
        with self.database() as db:
            rows = db.execute("""SELECT * FROM jobs WHERE status != 'uploading'
                                 ORDER BY created_at DESC LIMIT 20""").fetchall()
        return [self.public(row) for row in rows]

    def reserve(self, name, ext, start):
        with self.database() as db:
            db.execute('BEGIN IMMEDIATE')
            active = db.execute("""SELECT count(*) FROM jobs
                                   WHERE status IN ('uploading', 'queued', 'processing')""").fetchone()[0]
            if active >= 3:
                raise QueueFull
            job = uuid4().hex
            db.execute("""INSERT INTO jobs (id,name,ext,video_start,created_at,status)
                          VALUES (?, ?, ?, ?, ?, 'uploading')""",
                       (job, name, ext, start, datetime.now(timezone.utc).isoformat()))
        return job

    def set_status(self, job, status, message='', defect_ids=()):
        with self.database() as db:
            db.execute('UPDATE jobs SET status=?, message=?, result=? WHERE id=?',
                       (status, message, json.dumps(defect_ids), job))

    def forget_upload(self, job):
        self.remove_media(job)
        with self.database() as db:
            db.execute("DELETE FROM jobs WHERE id=? AND status='uploading'", (job,))

    def recover(self):
        with self.database() as db:
            db.execute("UPDATE jobs SET status='queued' WHERE status='processing' AND attempts < 2")
            db.execute("""UPDATE jobs SET status='failed', message='处理服务中断，请重新上传片段。'
                          WHERE status='processing' AND attempts >= 2""")
            cutoff = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
            stale = db.execute("""DELETE FROM jobs WHERE status='uploading' AND created_at < ?
                                  RETURNING id""", (cutoff,)).fetchall()
            finished = db.execute("SELECT id FROM jobs WHERE status IN ('completed', 'failed')").fetchall()
        for row in stale + finished:
            self.remove_media(row['id'])

    def claim(self):
        with self.database() as db:
            row = db.execute("""
                UPDATE jobs SET status='processing', message='', attempts=attempts+1 WHERE id=(
                    SELECT id FROM jobs WHERE status='queued' ORDER BY created_at LIMIT 1
                ) RETURNING *
            """).fetchone()
        return dict(row) if row else None

    def inputs(self, job):
        return self.root / (job + '.video'), self.root / (job + '.gpx')

    def remove_media(self, job):
        for path in self.inputs(job):
            path.unlink(missing_ok=True)
