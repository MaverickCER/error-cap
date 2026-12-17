# error-cap: contracts, routes, database, tooling

## Structural contracts offered

Other packages and apps may rely on these shapes without importing error-cap.

| Contract     | Shape                                                                                                              |
| ------------ | ------------------------------------------------------------------------------------------------------------------ |
| Result       | `[data, undefined]` or `[undefined, error]`, frozen. Check `error`, never `data`.                                  |
| Error        | `NormalizedError`, `schemaVersion` 1, plain JSON data. The shape carries no trust: only built errors are published |
| Problem body | RFC 9457 `application/problem+json`; schema exported as `problemDetailsSchema`                                     |
| Catalog file | `errors.json` from `error-cap report`                                                                              |
| Log fields   | the object of `toLogProperties`: flat members plus `metadata`, `causes` and `problems`                             |

`errors.json`:

```json
{
  "package": "orders",
  "version": "1.0.0",
  "baseUrl": "https://example.test/errors",
  "codes": [
    {
      "code": "ORDERS.NOT_FOUND",
      "version": 1,
      "category": "not-found",
      "audience": "user",
      "status": "active",
      "since": "1.0.0",
      "title": "Order not found",
      "messageId": "orders.not_found"
    }
  ]
}
```

`status` is `active`, `deprecated` or `retired`.

## Structural contracts accepted

| Input                   | Accepted when it has                                        |
| ----------------------- | ----------------------------------------------------------- |
| Standard Schema failure | `issues[]` with `message` and optional `path`               |
| Valibot issues          | Valibot's issue shape                                       |
| Stripe error or body    | `type`, `code`, `decline_code`, `statusCode`                |
| HTTP response           | `status`, optional `headers.get` or record, optional `body` |
| Database error          | driver-specific `code`                                      |
| Clock                   | `now(): number`, only where passed                          |
| Source reader           | `read(file): Promise<string \| undefined>`                  |

## Routes

error-cap serves none. It ships the OpenAPI 3.1 schema of the problem body for apps to reference.

## Database

error-cap stores nothing and has no database manifest. `createErrorStore` is a bounded list in memory.

## CLI

| Command            | Does                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| `error-cap docs`   | keeps `@error` lines in doc comments true (needs the optional `typescript` peer)                       |
| `error-cap report` | writes `errors.json`, `ERRORS.md`, one page per code, and the problem schema; `--check` fails on drift |

The CLI is a tool: it may use the machine in development, build and CI. Its plan is the pure function
`planErrorReport`, and the `./tooling` entry exports that same function, so both produce the same bytes. The entry is pure and
browser-safe: it also holds `parseReportArguments`, `compareReportPlan` and `unsafeReportPaths`, which the command uses,
and `defaultToolingMessages` (English, replaceable). File reading and writing stay in the bin.

## Package manifest

`package.json` gets the `maverickcer` field: owners, security contact, support period, data handled (none stored),
environment names (none), defaults reference, database manifest (none), tooling entries (`docs`, `report`).

## Ambient use

No environment, file, network or clock reads in runtime entries. `tryCatch` uses the platform's `setTimeout` and
`AbortController`, and only when the caller passes `timeoutMs` or `signal`. We read that as a capability the caller
gave.
