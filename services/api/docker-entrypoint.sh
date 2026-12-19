#!/bin/sh
set -e

npm run migrate

if [ "${SEED_ON_START:-false}" = "true" ]; then
  npm run seed
fi

exec npm run start
