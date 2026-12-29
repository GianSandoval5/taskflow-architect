"""Exercise real HTTP, JWT, user isolation and eventually consistent analytics."""

import csv
import io
import json
import os
import secrets
import subprocess
import time
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener

BASE = os.getenv("BASE_URL", "http://127.0.0.1:8080") + "/api/"


class Client:
    def __init__(self):
        self.http = build_opener(HTTPCookieProcessor(CookieJar()))

    def call(self, method, path, data=None, expected=200):
        req = Request(
            BASE + path,
            method=method,
            headers={"Content-Type": "application/json"},
            data=json.dumps(data).encode() if data is not None else None,
        )
        try:
            response = self.http.open(req, timeout=7)
        except HTTPError as exc:
            response = exc
        with response:
            raw = response.read().decode()
            assert response.code == expected, (method, path, response.code, raw[:140])
            if path.endswith(".csv"):
                return list(csv.DictReader(io.StringIO(raw)))
            return json.loads(raw) if raw else None

    def register(self):
        credentials = {
            "email": secrets.token_hex(10) + "@example.org",
            "password": secrets.token_hex(18),
        }
        assert self.call("POST", "auth/register", credentials, 201) == {
            "email": credentials["email"]
        }

    def wait_for_report(self, pending, completed):
        for _ in range(50):
            data = self.call("GET", "reports")
            if (data["pending"], data["completed"]) == (pending, completed):
                return data
            time.sleep(0.3)
        raise AssertionError("Projection did not converge")


def compose(action):
    subprocess.run(["docker", "compose", action, "worker"], check=True, timeout=45)


def main():
    user, other = Client(), Client()
    user.call("GET", "tasks", expected=401)
    user.register()
    other.register()
    user.call("POST", "tasks", {"title": "  "}, 400)
    user.call("POST", "tasks", {"title": "Test", "ownerId": "bad"}, 400)
    stop_worker = os.getenv("TEST_RECOVERY") == "1"
    if stop_worker:
        compose("stop")
    try:
        task = user.call("POST", "tasks", {"title": " Pendiente de revisión "}, 201)
        assert task["title"] == "Pendiente de revisión"
        path = "tasks/" + task["id"]
        user.call("PATCH", path, {"status": "UNKNOWN"}, 400)
        for verb in ("GET", "DELETE", "PATCH"):
            other.call(verb, path, {"status": "DONE"} if verb == "PATCH" else None, 404)
        assert other.call("GET", "tasks") == []
        assert user.call("PATCH", path, {"status": "DONE"})["completedAt"]
        assert user.call("GET", path)["status"] == "DONE"
        if stop_worker:
            user.call("GET", "reports", expected=503)
    finally:
        if stop_worker:
            compose("start")
            subprocess.run(["bash", "scripts/wait.sh"], check=True)
    data = user.wait_for_report(0, 1)
    assert data["averageSeconds"] >= 0
    assert user.call("GET", "reports.csv")[0]["completed"] == "1"
    assert other.call("GET", "reports")["total"] == 0
    user.call("PATCH", path, {"status": "IN_PROGRESS"})
    assert user.wait_for_report(1, 0)["averageSeconds"] is None
    user.call("DELETE", path, expected=204)
    user.wait_for_report(0, 0)
    user.call("POST", "auth/logout", {}, 204)
    user.call("GET", "tasks", expected=401)
    print("OK: sessions, ownership, validation, status changes, JSON, CSV, deletion")
    if stop_worker:
        print("OK: writes survived worker downtime")


if __name__ == "__main__":
    main()
