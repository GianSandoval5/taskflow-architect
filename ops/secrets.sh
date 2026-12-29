#!/bin/sh
# Each service mounts only its own read-only volume. Regenerating a password
# on an ordinary restart would invalidate a persistent database.
set -eu
umask 077
generate() {
  if [ ! -s "$1" ]; then
    od -An -N32 -tx1 /dev/urandom | tr -d ' \n' > "$1.tmp"
    [ "$(wc -c < "$1.tmp")" -eq 64 ]
    mv "$1.tmp" "$1"
  fi
  chmod 0444 "$1"
}
generate /db/admin
generate /db/api
generate /db/worker
generate /broker/amqp
generate /api/jwt
cp -f /db/api /api/db
cp -f /db/worker /worker/db
cp -f /broker/amqp /api/amqp
cp -f /broker/amqp /worker/amqp
chmod 0444 /api/db /worker/db /api/amqp /worker/amqp
