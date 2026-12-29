#!/bin/sh
set -eu
export API_PASSWORD="$(cat /run/taskflow/api)"
export METRICS_PASSWORD="$(cat /run/taskflow/worker)"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv api_pass API_PASSWORD
\getenv metrics_pass METRICS_PASSWORD
CREATE ROLE api_user LOGIN PASSWORD :'api_pass';
CREATE ROLE metrics_user LOGIN PASSWORD :'metrics_pass';
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO api_user;
CREATE SCHEMA analytics AUTHORIZATION metrics_user;
ALTER ROLE metrics_user SET search_path TO analytics;
SQL
unset API_PASSWORD METRICS_PASSWORD
