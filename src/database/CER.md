# Database adapter: Consume, Enhance, Replicate

Checked 2026-12-11. Shared research and defaults: [../../../CER.md](../../CER.md).

## Consume

- PostgreSQL SQLSTATE classes are a published standard (class 08 connection, 23 integrity constraint, 40 transaction rollback, 53 resources). node-postgres errors carry `code`, `severity`, `constraint`, `table`. better-sqlite3 and mysql2 use `SQLITE_*` and `ER_*` codes. I did **not** re-fetch these docs in this pass; the tables are limited to well-known codes and must be re-checked before release.
- Drizzle wraps driver errors and keeps them in `cause`; the cause walk reaches them. No Drizzle import.

## Enhance

- **Security:** SQL text, parameters and the PostgreSQL `detail` field (it contains row values) are never read. Connection strings in messages are redacted by the core.
- **Global best practice:** a SQLSTATE alone is ambiguous, so the caller names the `driver` and the shape must also match (for Postgres: a `severity` or `routine` or `constraint` field).
- Retry is `true` only for the documented transient states (serialization failure 40001, deadlock 40P01); everything else is `false` or unknown.
- Unknown codes stay `CORE.UNKNOWN`.

## Defaults

`driver` is required. No other option.

## Replicate

The database entry has nothing user-facing and keeps no metrics.

## Runtime and framework

- **Platform APIs:** the database entry uses none beyond the language.
- **Runs on:** Node 24 via `test/adapters.test.ts`; not tested elsewhere.
- **Framework coupling:** the database entry has none.
- **Fallbacks:** the database entry needs none.
- **Limits:** MySQL and SQLite tables are short on purpose.

Checked 2026-12-11 against src/database/index.ts.

PostgreSQL SQLSTATE `23505` (unique_violation), `40001` (serialization_failure) and `40P01` (deadlock_detected) were checked on 2026-12-12 against the PostgreSQL error codes appendix (postgresql.org/docs/current/errcodes-appendix.html). The MySQL names were checked on 2026-12-14 against the [MySQL 8.4 server error reference](https://dev.mysql.com/doc/mysql-errors/8.4/en/server-error-reference.html), and the SQLite names against [SQLite result codes](https://www.sqlite.org/rescode.html). SQLite drivers may report only primary codes, so a unique violation can arrive as `SQLITE_CONSTRAINT`. `PROTOCOL_CONNECTION_LOST` comes from the Node MySQL drivers and was not checked against their documentation.
