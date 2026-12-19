#!/bin/sh
set -e

CORE_PASS="${CORE_DB_PASSWORD:-core_dev_pass}"
PAYMENT_PASS="${PAYMENT_DB_PASSWORD:-payment_dev_pass}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v core_pass="$CORE_PASS" -v payment_pass="$PAYMENT_PASS" <<'EOSQL'
SELECT format('CREATE ROLE core_app LOGIN PASSWORD %L', :'core_pass')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'core_app')\gexec

SELECT format('CREATE ROLE payment_app LOGIN PASSWORD %L', :'payment_pass')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'payment_app')\gexec

ALTER ROLE core_app SET statement_timeout = '5s';
ALTER ROLE payment_app SET statement_timeout = '5s';

SELECT 'CREATE DATABASE cinema_payment'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'cinema_payment')\gexec

SELECT 'CREATE DATABASE cinema_core_test'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'cinema_core_test')\gexec

REVOKE ALL ON DATABASE cinema_core FROM PUBLIC;
GRANT ALL PRIVILEGES ON DATABASE cinema_core TO core_app;

REVOKE ALL ON DATABASE cinema_core_test FROM PUBLIC;
GRANT ALL PRIVILEGES ON DATABASE cinema_core_test TO core_app;

REVOKE ALL ON DATABASE cinema_payment FROM PUBLIC;
GRANT ALL PRIVILEGES ON DATABASE cinema_payment TO payment_app;

\connect cinema_core
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO core_app;

\connect cinema_core_test
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO core_app;

\connect cinema_payment
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO payment_app;
EOSQL
