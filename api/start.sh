#!/bin/sh
set -eu
if [ -f /run/taskflow/db ]; then
  export DATABASE_URL="postgresql://api_user:$(cat /run/taskflow/db)@db:5432/taskflow"
  export AMQP_URL="amqp://taskflow:$(cat /run/taskflow/amqp)@broker:5672"
  export JWT_SECRET="$(cat /run/taskflow/jwt)"
fi
if [ "${RUN_MIGRATIONS:-true}" = true ]; then
  ./node_modules/.bin/prisma migrate deploy
fi
exec node dist/src/main.js
