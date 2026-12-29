#!/bin/sh
set -eu
if [ -f /run/taskflow/db ]; then
  export DATABASE_URL="postgresql://metrics_user:$(cat /run/taskflow/db)@db:5432/taskflow"
  export AMQP_URL="amqp://taskflow:$(cat /run/taskflow/amqp)@broker:5672"
fi
exec python -m uvicorn main:app --host 0.0.0.0 --port 8000 --no-access-log
