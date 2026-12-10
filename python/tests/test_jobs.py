import asyncio
import time
from dataclasses import replace

import pytest

from app.config import settings
from app.services.jobs import JobManager, JobQueueFull
from app.services.knowledge import KnowledgeStore


def test_job_capacity_and_restart_marks_unfinished(tmp_path):
    async def run():
        store = KnowledgeStore(tmp_path / "jobs.sqlite3")
        store.initialize()
        jobs = JobManager(store, replace(settings, job_max_pending=1, job_workers=1))
        await jobs.start()
        other = JobManager(store, settings)
        with pytest.raises(RuntimeError, match="其他实例"):
            await other.start()
        async def work():
            return {"done": True}
        first = jobs.submit("scope-a", "test", work)
        with pytest.raises(JobQueueFull):
            jobs.submit("scope-a", "test", work)
        assert jobs.get("scope-b", first["id"]) is None
        await jobs.close()
        assert jobs.get("scope-a", first["id"])["status"] == "succeeded"
        with store.connect() as db:
            now = time.time()
            db.execute("INSERT INTO jobs VALUES('unfinished','scope-a','test','running',NULL,NULL,?,?)", (now, now))
        await jobs.start()
        assert jobs.get("scope-a", "unfinished")["error"] == "service_restarted"
        await jobs.close()
    asyncio.run(run())
