"""Runs explicitly in CI against the worker's PostgreSQL role."""

import os
import unittest
from uuid import uuid4

from projection import Event, apply, database, report


@unittest.skipUnless(os.getenv("TEST_POSTGRES"), "Requires isolated PostgreSQL")
class ProjectionTests(unittest.TestCase):
    def test_duplicate_reordering_delete_and_isolation(self):
        task = uuid4()
        owner = uuid4()
        initial = Event(
            taskId=task,
            ownerId=owner,
            version=1,
            action="created",
            status="PENDING",
            createdAt="2026-01-01T00:00:00Z",
            completedAt=None,
        )
        done = Event(
            **{
                **initial.model_dump(),
                "action": "updated",
                "version": 2,
                "status": "DONE",
                "completedAt": "2026-01-01T00:02:00Z",
            }
        )
        deleted = done.model_copy(update={"action": "deleted", "version": 3})
        try:
            self.assertTrue(apply(done))
            self.assertFalse(apply(done))
            self.assertFalse(apply(initial))
            self.assertEqual(report(owner)["averageSeconds"], 120)
            self.assertEqual(report(owner)["total"], 1)
            self.assertEqual(report(uuid4())["total"], 0)
            self.assertTrue(apply(deleted))
            self.assertFalse(apply(done))
            self.assertEqual(report(owner)["total"], 0)
        finally:
            with database() as db:
                db.execute("DELETE FROM task_metrics WHERE task_id = %s", (task,))
