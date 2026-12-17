# error-cap

[![CI](https://github.com/MaverickCER/error-cap/actions/workflows/contract.yml/badge.svg)](https://github.com/MaverickCER/error-cap/actions/workflows/contract.yml)
[![npm version](https://img.shields.io/npm/v/%40maverickcer%2Ferror-cap)](https://www.npmjs.com/package/@maverickcer/error-cap)
[![Coverage: the lowest of line, statement, function and branch coverage](https://img.shields.io/endpoint?url=https://MaverickCER.github.io/error-cap/coverage-badge.json)](https://MaverickCER.github.io/error-cap/coverage.json)
[![Mutation score: the share of applicable mutants the tests detect](https://img.shields.io/endpoint?url=https://MaverickCER.github.io/error-cap/mutation-badge.json)](https://MaverickCER.github.io/error-cap/mutation.json)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/MaverickCER/error-cap/badge)](https://scorecard.dev/viewer/?uri=github.com/MaverickCER/error-cap)
[![Socket Badge](https://badge.socket.dev/npm/package/@maverickcer/error-cap/latest)](https://socket.dev/npm/package/@maverickcer/error-cap)
[![License](https://img.shields.io/npm/l/%40maverickcer%2Ferror-cap)](LICENSE)

**Zero-dependency, runtime-agnostic error normalization, default-deny client output, localization and troubleshooting.**

## Why it exists

Errors reach users as stack traces, raw provider messages or "Something went wrong". error-cap turns anything thrown into one typed error. It carries a message id, a plain-English next step for the reader and a fix for the developer.

It is for TypeScript teams that ship forms, payments or APIs and need errors that are safe to send, easy to translate and quick to fix. Errors are where users leave and where incidents start, so each one should say what to do next.

## How it differs

Most error libraries stop at serialization, logging or one provider. `serialize-error` copies every property it finds, with no redaction and no size limits. Sentry groups errors by stack and message, so renaming a message splits a group.

error-cap classifies by explicit identity (`NAMESPACE.CODE`), never by message text. It publishes only what a definition declares, keeps no thrown message by default, and bounds every pass. Its adapters map Stripe, fetch, database and Valibot errors to the same shape. Competitor details and sources are in [CER.md](CER.md).

## What it does

`normalizeError` accepts any thrown value and never throws on one, and a `limits` setting it cannot use falls back to the defaults. The result records it as `inspection-failed` at `options`. A bad `groups`, parser id or `context` is a setup mistake and throws. The result carries an identity, a level, groups, a message id, troubleshooting, retry data, causes and a fingerprint. `tryCatch` returns `[data, error]` with that typed error, `toClientError` produces the safe public shape, and `toLogProperties` produces fields for a logger such as LogTape.

### Small entry for browser code

`@maverickcer/error-cap/result` holds the result pair, definitions, redaction and `guard`, a guarded call that never throws. It loads no normalizer, parser or serializer, targets ES2020 and reads no environment, so a browser bundle leaves the normalizer out. Minified and gzip-compressed, an app that imports the result pair and `defineError` pays about 21 KiB. One that imports `normalizeError` and `toClientError` from the root pays about 26 KiB. The secret patterns are most of that, and they run on every diagnostic. The root entry re-exports the same functions and types; import `Result` from `@maverickcer/error-cap/result` in code that must not pull in the normalizer.

```ts
import { defineError, defineErrors, fail, guard } from "@maverickcer/error-cap/result"
```

A definition declares each public parameter with a type, and message text fills `{name}` and `{$name}` from them. A value is filled once and never read for placeholders. Write `{{` and `}}` for a literal brace. `definition.create()` makes a plain `Error` to throw: pass what you catch through `normalizeError` or `tryCatch` first. `toClientError` publishes anything this library did not build as `CORE.UNKNOWN`.

```ts
const tooLarge = defineError({
  namespace: "EXPORT",
  code: "TOO_LARGE",
  category: "validation",
  publicMessage: "An export holds at most {limit} rows.",
  parameters: { limit: { type: "integer", min: 1 } },
  troubleshooting: { text: "Narrow the filter and export again.", action: "fix-input" },
})
throw tooLarge.create({ parameters: { limit: 500 } })
```

Client output holds only the fields listed in [PRIVACY.md](PRIVACY.md#what-a-client-receives). A value from your code appears only where the definition declares it.

### See it run

A refund call throws a plain `Error` whose message holds an email address. The example prints what the client gets, then selected log fields. `tryCatch` keeps no thrown text by default, so the address never reaches the log. `diagnostics: "full"` keeps the message as unredacted text apart from listed formats, sensitive keys and your `values`.

```text
$ node examples/refund/demo.mjs
{
  "code": "PAY.REFUND_FAILED",
  "category": "payment",
  "message": "The refund could not be completed.",
  "messageId": "pay.refund_failed",
  "troubleshooting": {
    "action": "contact-support",
    "id": "pay.refund_failed.troubleshooting"
  },
  "retry": {
    "retryable": "unknown"
  }
}
{
  "errorCode": "PAY.REFUND_FAILED",
  "level": "fatal",
  "groups": [
    "payments:refunds"
  ],
  "fingerprint": "PAY.REFUND_FAILED@1|demo.mjs:tryCatch.definitions",
  "fix": "Check the processor dashboard for the payment id.",
  "nextStep": "contact-support"
}
```

## Install and verify

```sh
npm install @maverickcer/error-cap
```

Needs Node.js 22 or later. There is no runtime dependency. The entries other than `@maverickcer/error-cap/node`, `@maverickcer/error-cap/docs` and the `error-cap` command use no Node API.

```ts
import { defineError, tryCatch, toClientError } from "@maverickcer/error-cap"

const notFound = defineError({
  namespace: "ORDERS",
  code: "NOT_FOUND",
  category: "not-found",
  publicMessage: "We could not find that order.",
  troubleshooting: { text: "Check the order number and try again.", action: "fix-input" },
  developerFix: "Confirm the id exists in the orders table.",
})

// Stands for your data layer.
const loadOrder = async () => {
  throw notFound.create()
}

const [order, error] = await tryCatch(loadOrder, { definitions: [notFound] })
console.log(error ? toClientError(error).message : order)
```

It prints `We could not find that order.`

To verify it, run `npm test` in a clone.

## Fit and capabilities

Use it at every boundary where an error leaves your code: HTTP handlers, form actions, jobs and provider calls.

- **Normalize:** any value, with causes, aggregates and size limits.
- **Redact:** By default an error keeps no thrown message. `diagnostics: "full"` is unredacted text: treat it as holding secrets and personal data. The package hides only sensitive keys in structured data and the `values` you pass. It also replaces a URL's user part and a listed set of token and number formats where it sees them; do not rely on that. See [PRIVACY.md](PRIVACY.md).
- **Localize:** `createMessageResolver` picks the reader's language, then falls back to your default.
- **Respond:** `toClientError`, `toHttpResponse` and `toProblemDetails` (RFC 9457) from `@maverickcer/error-cap/http`, plus `toProblemResponse`, `isProblemDetails`, `httpStatusFrom` and `problemDetailsSchema`. They publish only an error this library built; any other value goes out as `CORE.UNKNOWN`. The status is yours to give; left out, it is the definition's `httpStatus` (500 when unknown). A status that carries no body (1xx, 204, 205, 304) is refused. Error responses send `cache-control: no-store` unless you set `cacheControl`. Rebuild a received error with `fromProblemDetails` or the normalizer.
- **Return:** `ok`, `err`, `fail`, `invalidInput`, `guard`, `all`, `match`, `isOk`, `isErr` and `unwrapOr` for `[data, error]` pairs, and `errorDocsUrl` for the page of a code. `normalizeError`, `fail` and `tryCatch` keep no thrown message unless you ask (`diagnostics: "full"`).
- **Adapt:** `@maverickcer/error-cap/stripe`, `/fetch`, `/database`, `/standard-schema` and `/valibot`.
- **Replace a part:** write your own parser, database driver, message resolver, error store or source reader against its typed contract. Then run the matching case list from `@maverickcer/error-cap/conformance` with `runCases` (or one test per case) in any test framework. Each object declares `contract: 1`.
- **Observe:** levels, groups and fingerprints, `toLogProperties` for a logger, `toOtelAttributes` for OpenTelemetry, and `createErrorStore` for a dev panel.
- **Document:** `defineErrors` declares a catalog in one call. `npx @maverickcer/error-cap docs` keeps `@error` lines in your TypeDoc comments true. `npx @maverickcer/error-cap report` writes an error index, one page per code and the problem schema (`planErrorReport` gives the same files as data). The pure parts of that command, with no Node API, are in `@maverickcer/error-cap/tooling`: `planErrorReport`, `parseReportArguments`, `compareReportPlan` and `unsafeReportPaths`.

CI runs the tests and the smoke program on Node 22 and 24, and the same smoke program on Bun and Deno. It also runs the small `@maverickcer/error-cap/result` entry in Chromium (`.github/workflows/runtimes.yml`). The code uses only ES2022, so other runtimes should work, but Cloudflare Workers and React Native are not tested here. Extend it with your own definitions, parsers and redaction rules.

## Limits and when not to use it

Where `Error.isError` is missing, errors from another realm may lack stack and origin.

Size limits bound what is read and kept. An aggregate keeps 50 errors by default (`limits.maxAggregateErrors`). The rest are counted in `error.truncated`, so `aggregate.errors.length` and `aggregateCount` in logs are not the total. JavaScript still has to list an object's keys before any library can cut them. So normalizing an object with millions of keys costs time in line with its size.
error-cap does not log, send or store anything. Use a logger for that.

Redaction patterns cannot recognise every name or street address, so keep personal values out of messages. A parser or proxy trap that never returns cannot be interrupted. Parsers are trusted in-process code. A SQLite driver that reports only primary result codes turns a unique violation into a general constraint one.

Choose another tool when you only need stack grouping and alerts, which a hosted error tracker does better.

## Security and supply chain

error-cap makes no network calls, reads no environment variables and has no runtime dependencies. Its output is limited, and the client shape holds only declared values, never the real message or the stack. Report a vulnerability as [SECURITY.md](SECURITY.md) describes. The generated dependency list is in [ADOPTION.md](ADOPTION.md). The data-handling description is [PRIVACY.md](PRIVACY.md), which is not legal advice.

<!-- ASVS:START -->

Level 1 is not complete: the open rows are listed in the map.

The requirements your application meets on its own are listed in [the map](https://github.com/MaverickCER/error-cap/blob/main/specs/asvs.md#your-applications-duty).

| Level | Met | Assisted | Open | Your application's duty | Not applicable | Met or assisted  |
| ----- | --- | -------- | ---- | ----------------------- | -------------- | ---------------- |
| 1     | 13  | 3        | 1    | 53                      | 0              | 16 of 17 (94.1%) |
| 2     | 30  | 5        | 2    | 146                     | 0              | 35 of 37 (94.6%) |
| 3     | 8   | 2        | 2    | 80                      | 0              | 10 of 12 (83.3%) |

### What stays with your application

Each line is a requirement your application meets, with what error-cap offers for it.

- 1.1.2: Encode at the last step: serialize the returned body with your framework's JSON serializer and send the returned content type.
- 2.2.2: Validate your input on the server; the Standard Schema and Valibot parsers turn a failed validation into field errors.
- 3.2.2: Show the public message as text (textContent), never as HTML: a message can hold values you declared and passed as parameters, and error-cap does not encode them for HTML.
- 3.4.1: Send Strict-Transport-Security on every response; pass strictTransportSecurity to the response helpers for error responses.
- 14.2.7: Clear the error store when you no longer need its entries; maxEntries bounds it.
- 16.1.1: Document your logging; toLogProperties gives a fixed set of field names to list.
- 16.2.1: Add the time and the caller in your logger; toLogProperties gives the code, category and correlation id.
- 16.3.4: Log unexpected errors; normalizeError and toLogProperties turn any thrown value into a bounded record.
- 16.4.2: Protect your log store from unauthorized access and change.
- 16.4.3: Send logs to a separate system over a protected channel.
- 16.5.2: Give external calls a time limit; tryCatch and guard take timeoutMs and a signal.
- 16.5.4: Install a last-resort handler for unhandled errors and pass the value to normalizeError.

This describes engineering practice and the mapped tests, not a certification, audit result or legal claim. The full map, with the test or document behind each row, is [specs/asvs.md](https://github.com/MaverickCER/error-cap/blob/main/specs/asvs.md).
<!-- ASVS:END -->

## Maturity, versioning and support

The API is experimental; the policy is in [VERSIONING.md](VERSIONING.md). Releases come from changesets, so the changelog is `CHANGELOG.md` once one exists. Report bugs as [SUPPORT.md](SUPPORT.md) describes.

## Documentation

Start with [ADR 1](https://github.com/MaverickCER/error-cap/blob/main/specs/decisions/0001-why-error-cap-exists.md) for what the package is for and where it stops. [ADOPTION.md](ADOPTION.md) covers adopting it. [CER.md](CER.md) holds the research behind each choice, [PRIVACY.md](PRIVACY.md) the data handling and `docs/api-report` the public API.

## Next steps

- **Evaluate:** [ADOPTION.md](ADOPTION.md) and [CER.md](CER.md).
- **Integrate:** The install example above, then the exports in [AGENTS.md](AGENTS.md).
- **Verify:** [SECURITY.md](SECURITY.md), [PRIVACY.md](PRIVACY.md) and `test/architecture.test.ts`.

Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Release process: [RELEASING.md](RELEASING.md). License: [MIT](LICENSE).
