from contextlib import asynccontextmanager
from threading import Event, Thread
from typing import Literal
from uuid import UUID

from fastapi import FastAPI, HTTPException, Response

from consumer import consume, ready
from projection import database, initialize, report, to_csv


@asynccontextmanager
async def lifespan(app: FastAPI):
    initialize()
    stop = Event()
    thread = Thread(target=consume, args=(stop,), daemon=True)
    thread.start()
    try:
        yield
    finally:
        stop.set()
        thread.join(timeout=5)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None)


@app.get("/health")
def health():
    if not ready.is_set():
        raise HTTPException(503, "Consumer disconnected")
    with database() as db:
        db.execute("SELECT 1")
    return {"status": "ok"}


@app.get("/reports/{owner}")
def metrics(owner: UUID, format: Literal["json", "csv"] = "json"):
    data = report(owner)
    if format == "csv":
        return Response(to_csv(data), media_type="text/csv")
    return data
