-- Script khởi tạo 1 lần trên Render PostgreSQL (chạy bằng tài khoản quản trị qua External Database URL).
-- Thay <sinh-bang-openssl-rand-hex-24> trước khi chạy. Không lưu mật khẩu thật vào Git.

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS payment;

CREATE ROLE core_app LOGIN PASSWORD '<sinh-bang-openssl-rand-hex-24>';
CREATE ROLE payment_app LOGIN PASSWORD '<sinh-bang-openssl-rand-hex-24>';

GRANT USAGE, CREATE ON SCHEMA core TO core_app;
GRANT USAGE, CREATE ON SCHEMA payment TO payment_app;
GRANT USAGE ON SCHEMA public TO core_app, payment_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

ALTER ROLE core_app SET search_path = core, public;
ALTER ROLE payment_app SET search_path = payment, public;
ALTER ROLE core_app SET statement_timeout = '5s';
ALTER ROLE payment_app SET statement_timeout = '5s';
