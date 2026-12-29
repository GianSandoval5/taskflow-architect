"""Durable, per-task projections. An older event cannot undo a deletion."""

import csv
import io
import json
import os
from datetime import UTC, datetime
from typing import Literal, Self
from uuid import UUID

import psycopg
from pydantic import AwareDatetime, BaseModel, PositiveInt, model_validator


class Event(BaseModel):
    taskId: UUID
    ownerId: UUID
    version: PositiveInt
    action: Literal["created", "updated", "deleted"]
    status: Literal["PENDING", "IN_PROGRESS", "DONE"]
    createdAt: AwareDatetime
    completedAt: AwareDatetime | None

    @model_validator(mode="after")
    def validate_time(self) -> Self:
        if (self.status == "DONE") != (self.completedAt is not None):
            raise ValueError("Status and completion date disagree")
        return self

    def duration(self) -> float | None:
        if self.completedAt is None:
            return None
        return max(0.0, (self.completedAt - self.createdAt).total_seconds())


def database():
    return psycopg.connect(
        os.environ["DATABASE_URL"],
        connect_timeout=3,
        options="-c statement_timeout=3000",
    )


def initialize():
    with database() as db:
        db.execute("""CREATE TABLE IF NOT EXISTS task_metrics (
            task_id uuid PRIMARY KEY, owner_id uuid NOT NULL, version integer NOT NULL,
            deleted boolean NOT NULL, duration_seconds double precision
        )""")
        db.execute(
            "CREATE INDEX IF NOT EXISTS metrics_owner ON task_metrics (owner_id) WHERE NOT deleted"
        )


def apply(event: Event) -> bool:
    with database() as db:
        change = db.execute(
            """
            INSERT INTO task_metrics (task_id,owner_id,version,deleted,duration_seconds)
            VALUES (%s,%s,%s,%s,%s)
            ON CONFLICT (task_id) DO UPDATE
            SET version=EXCLUDED.version, deleted=EXCLUDED.deleted,
                duration_seconds=EXCLUDED.duration_seconds
            WHERE task_metrics.version < EXCLUDED.version
              AND task_metrics.owner_id=EXCLUDED.owner_id
        """,
            (
                event.taskId,
                event.ownerId,
                event.version,
                event.action == "deleted",
                event.duration(),
            ),
        )
        if not change.rowcount:
            return False
        # PostgreSQL publishes only after the projection commits.
        db.execute(
            "SELECT pg_notify('taskflow_activity', %s)",
            (event.model_dump_json(exclude={"createdAt", "completedAt"}),),
        )
    return True


def report(owner: UUID) -> dict:
    with database() as db:
        pending, done, average = db.execute(
            """
            SELECT count(*) FILTER (WHERE duration_seconds IS NULL),
                   count(duration_seconds),avg(duration_seconds)
            FROM task_metrics WHERE owner_id=%s AND NOT deleted
        """,
            (owner,),
        ).fetchone()
    return {
        "pending": pending,
        "completed": done,
        "total": pending + done,
        "averageSeconds": round(average, 3) if average is not None else None,
        "generatedAt": datetime.now(UTC).isoformat(),
    }


def to_csv(metrics: dict) -> str:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=list(metrics))
    writer.writeheader()
    writer.writerow(metrics)
    return buf.getvalue()


def log(event: str, **values):
    print(json.dumps({"event": event, **values}), flush=True)
