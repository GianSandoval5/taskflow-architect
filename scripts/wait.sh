#!/usr/bin/env bash
set -euo pipefail
for i in {1..90}; do
  if curl --max-time 3 -fs "http://127.0.0.1:${TASKFLOW_PORT:-8080}/api/health" >/dev/null &&
     docker compose exec -T worker python -c 'import urllib.request as u; u.urlopen("http://localhost:8000/health", timeout=2)' >/dev/null 2>&1; then
    echo "API and worker ready"
    exit 0
  fi
  sleep 2
done
docker compose ps -a
exit 1
