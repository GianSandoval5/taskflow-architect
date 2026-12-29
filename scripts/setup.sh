#!/usr/bin/env bash
# Run as the local operator. No sudo, user creation or global changes.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v docker >/dev/null || { echo 'Instala Docker con Compose v2.' >&2; exit 1; }
docker compose config --quiet
docker compose up --build -d
bash scripts/wait.sh
docker compose ps
printf 'TaskFlow disponible en http://127.0.0.1:%s\n' "${TASKFLOW_PORT:-8080}"
