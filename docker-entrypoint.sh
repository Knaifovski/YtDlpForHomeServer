#!/bin/sh
set -eu

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

if [ "$(id -u)" = "0" ]; then
    groupmod -o -g "$PGID" app
    usermod -o -u "$PUID" app

    mkdir -p /data
    chown -R app:app /data /home/app

    # /downloads is intentionally NOT chowned: use PUID/PGID matching its owner.
    exec gosu app "$@"
fi

exec "$@"
