"""有界后台队列。结果持久化；单实例重启时明确标记未完成任务失败。"""
from __future__ import annotations

import asyncio
import json
import os
import time
import uuid

from app.llm_client import LLMError
from app.services.knowledge import KnowledgeError, KnowledgeStore


class JobQueueFull(RuntimeError):
    pass


class JobManager:
    def __init__(self, store: KnowledgeStore, settings):
        self.store, self.settings = store, settings
        self.queue = None
        self.workers = []
        self._lock_file = None

    def _claim_runtime(self):
        # 避免两个进程共享数据库时互相标记任务失败；当前队列采用单进程部署。
        handle = open(str(self.store.path) + ".lock", "a+b")
        if handle.seek(0, 2) == 0:
            handle.write(b"0")
            handle.flush()
        handle.seek(0)
        try:
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            handle.close()
            raise RuntimeError("AI 数据库已被其他实例使用，请使用单进程或独立数据库") from None
        self._lock_file = handle

    async def start(self):
        self._claim_runtime()
        with self.store.connect() as db:
            db.execute("UPDATE jobs SET status='failed',error='service_restarted',updated_at=? WHERE status IN ('pending','running')",
                       (time.time(),))
            db.execute("DELETE FROM jobs WHERE updated_at < ?", (time.time() - self.settings.job_retention_seconds,))
        self.queue = asyncio.Queue(maxsize=self.settings.job_max_pending)
        self.workers = [asyncio.create_task(self._worker()) for _ in range(self.settings.job_workers)]

    async def close(self):
        if self._lock_file is None:
            return
        if self.queue is not None:
            try:
                await asyncio.wait_for(self.queue.join(), self.settings.llm_total_timeout_seconds + 3)
            except TimeoutError:
                pass
        for worker in self.workers:
            worker.cancel()
        await asyncio.gather(*self.workers, return_exceptions=True)
        self.workers.clear()
        with self.store.connect() as db:
            db.execute("UPDATE jobs SET status='failed',error='service_shutdown',updated_at=? WHERE status IN ('pending','running')",
                       (time.time(),))
        self._lock_file.close()
        self._lock_file = None

    def submit(self, scope_id, kind, factory):
        if self.queue is None or self.queue.full():
            raise JobQueueFull
        job_id, now = uuid.uuid4().hex, time.time()
        with self.store.connect() as db:
            db.execute("DELETE FROM jobs WHERE updated_at < ? AND status IN ('succeeded','failed')",
                       (now - self.settings.job_retention_seconds,))
            if db.execute("SELECT count(*) FROM jobs").fetchone()[0] >= 1000:
                raise JobQueueFull
            db.execute("INSERT INTO jobs VALUES(?,?,?,'pending',NULL,NULL,?,?)", (job_id, scope_id, kind, now, now))
            self.store._audit(db, scope_id, "submit_job", job_id)
        self.queue.put_nowait((job_id, factory))
        return self.get(scope_id, job_id)

    def get(self, scope_id, job_id):
        with self.store.connect() as db:
            row = db.execute("SELECT * FROM jobs WHERE scope_id=? AND id=? AND updated_at>=?",
                             (scope_id, job_id, time.time() - self.settings.job_retention_seconds)).fetchone()
        if row is None:
            return None
        data = dict(row)
        data.pop("scope_id")
        data["result"] = json.loads(data["result"]) if data["result"] else None
        return data

    def _update(self, job_id, status, result=None, error=None):
        with self.store.connect() as db:
            db.execute("UPDATE jobs SET status=?,result=?,error=?,updated_at=? WHERE id=?",
                       (status, json.dumps(result, ensure_ascii=False) if result is not None else None,
                        error, time.time(), job_id))

    async def _worker(self):
        while True:
            job_id, factory = await self.queue.get()
            try:
                self._update(job_id, "running")
                result = await factory()
                self._update(job_id, "succeeded", result)
            except asyncio.CancelledError:
                self._update(job_id, "failed", error="service_shutdown")
                raise
            except LLMError as exc:
                self._update(job_id, "failed", error=exc.code)
            except KnowledgeError as exc:
                code = "vision_renderer_unavailable" if str(exc) == "PPTX 视觉识别需要安装 LibreOffice" else "document_parse_or_quota_error"
                self._update(job_id, "failed", error=code)
            except Exception:
                self._update(job_id, "failed", error="job_failed")
            finally:
                self.queue.task_done()
