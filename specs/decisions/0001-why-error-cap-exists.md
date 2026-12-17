# ADR 1: Why error-cap exists

## Status

Accepted

## Context

error-cap is a TypeScript library that turns anything thrown into one typed error: a stable code, a safe message for the user, a next step, and redacted details for the developer. Its one job is to make sure that what leaves your code about a failure is predictable and safe to show. It does not log, alert or store. If you only need errors grouped and alerted on, an error tracker is the better pick.

Product facts below were read from each project's own pages on 2026-12-14. Ids such as `P4` point to a row in [SOURCES.md](SOURCES.md). A page that did not mention something does not prove the project lacks it.

### 1. The market

| Project                      | What it does well                                                                                             | Where it stops, for this package's job                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| serialize-error (P1)         | Turns an error into a plain object and back, handles circular references, has a depth option.                 | The page did not mention redaction or separating public from private data.               |
| error-serializer (P2)        | JSON-safe serialize and parse, follows `cause` and `AggregateError`, lets you include, exclude and transform. | No built-in redaction or size limits mentioned; hiding a secret is your own transform.   |
| Sentry (P3)                  | Groups events, follows causes (5 by default), scrubs sensitive data on its servers by default.                | A hosted service. Its job is finding errors afterwards, not shaping what your user sees. |
| @hapi/boom, http-errors (P4) | HTTP error objects with a safe response body for server errors.                                               | Built around status codes. The pages did not mention redaction or translation.           |
| neverthrow, Effect (P5)      | Errors in the type signature.                                                                                 | A programming style. The pages did not mention redaction of the error's content.         |
| verror (P6)                  | Cause chains and merged detail.                                                                               | The page did not mention redaction or limits.                                            |
| Pino, LogTape redaction (P7) | Redact log records by key path, field name or pattern.                                                        | They protect what is logged, not what is sent to a client.                               |

The gap: none of these pages described one dependency-free library that gives an error a stable code, keeps public and private text apart, keeps thrown text out of logs by default, limits the work, and carries a message id and a next step for translation.

**Consume, enhance, replicate.**

- **Consumed as it is:** the RFC 9457 problem details format (R1 to R3), LogTape's level names, and the Standard Schema and Valibot result shapes, read without depending on either library.
- **Enhanced:** serialize-error's plain-object round trip, with redaction, limits and a public and private split. Sentry's bounded walk of causes, kept at the same default of 5.
- **Rebuilt, and why:** reading unknown values and redacting text. Both had to run anywhere with no runtime dependency and never call code on the thrown value. Token formats come from the default rules of gitleaks (P8), generated from a pinned commit into the package, because the program itself is separate and the package has no runtime dependency.

### 2. Working with the others

- **Finding, alerting and history:** send `toLogProperties(error)` to Sentry or your log service. error-cap's fingerprint can group them.
- **Logging:** use LogTape or Pino, and keep their redaction on. error-cap redacts its diagnostics on a best-effort basis; theirs covers everything else you log.
- **Result types:** if you already use neverthrow or Effect, call `normalizeError` where the error enters it, and skip `tryCatch`.
- **HTTP frameworks:** `@maverickcer/error-cap/http` returns a status, headers and body for any of them. If you only need a status-code error object, boom or http-errors is simpler.
- **Serialization only:** if the other side is your own code and nothing sensitive is involved, serialize-error is smaller to learn.

## Decision

### 3. Why it must exist, and what it must do to justify that

These can be tested. If one stops being true, the package should change or stop.

1. **A client gets only text from your definitions, plus the `parameters` and `fields` that your own `create`, `fail` or parser set** (`test/privacy.test.ts`, `test/core.test.ts`). An object that only looks like an error publishes nothing of its own.
2. **Normalizing never throws**, whatever is thrown, including values built to break it (`test/core.test.ts`, `test/hostile-input-limits.test.ts`).
3. **Known secret shapes and sensitive names are hidden**, and length alone never hides anything (`test/redaction.test.ts`).
4. **No runtime dependency, and no ambient reads in the core or the adapters** (`test/architecture.test.ts`). A browser that only returns pairs imports `@maverickcer/error-cap/result` and nothing that reads thrown values.
5. **One definition is enough to start:** a code, a message and a next step.

### 7. The boundary

**The core service:** the `[data, error]` pair and its error shape; read any thrown value safely, give it an identity from definitions and parsers, keep public and diagnostic data apart, redact and limit both, serialize it, and supply the message id, next step and retry advice.

**Outside it:**

- Logging, alerting, metrics, storage and transport.
- Deciding the HTTP status, whether to retry, and doing the retry.
- Your user interface and how an error looks.
- Validating input. error-cap reads a validator's result; it does not validate.
- Catching errors you do not hand it. A global handler is yours.

**Helpers for prototyping and convenience.** Read their code before you run them in production, so you know what you are shipping.

- The adapters (`@maverickcer/error-cap/stripe`, `/fetch`, `/database`, `/standard-schema`, `/valibot`).
- `createErrorStore`, an in-memory list for a development panel.
- `@maverickcer/error-cap/node`, which adds the failing line from the source text your `read` function returns.
- `@maverickcer/error-cap/docs` and the `error-cap` command, which edit comments in your code and write the error catalog and its pages.
- `examples/`: a starting point, not a vetted deployment.

## Consequences

### 4. The long-term goal

Everything here is a goal. Some of it exists; the gaps are in section 5.

Every failure in an application, from a form field to a refund, arrives in one shape. Each has a code that never changes meaning, a sentence in the reader's language that says what to do, and a fix for the developer with a page that explains it. Adapters cover the providers and drivers an application uses, so little is left unknown. A check in the build fails when a code is missing text in a supported language or its documentation is out of date. The same behaviour is proven on servers, edge workers, browsers and React Native, and in other languages through the serialized format.

### 5. Today's limits

- **Version.** 0.0.0 and unreleased. Breaking changes are expected before 1.0.
- **Runtimes.** CI runs the test suite and the smoke program on Node 22 and 24. `.github/workflows/runtimes.yml` runs the same smoke program on Bun and Deno, and runs `@maverickcer/error-cap/result` in Chromium (`npm run test:browser`). Not tested in Cloudflare Workers or React Native.
- **Adapters.** Stripe, fetch, PostgreSQL, MySQL and SQLite errors, Standard Schema and Valibot. Everything else needs your definition or parser. The Stripe adapter is an error mapper: it reads a thrown Stripe error or a Stripe error body and gives a code, a retry hint and diagnostics. It contains no payment logic, calls no Stripe API and has no dependency on the Stripe SDK; payment flows belong to payment-cap.
- **Translations.** English default text only. You supply other languages.
- **Redaction.** It cannot find a secret with no known shape and no telling name, or most names and street addresses.
- **Speed.** No published measurements yet.
- **Interface.** No user interface or dev panel is included.

### 6. Risk

The package accepts no legal risk. It is a tool, provided and maintained as well as we can, and improved as real use teaches us more. Before v1.0.0, nothing in it has been reviewed by a legal professional or used in a regulated setting. The defaults are our best reading of the rules ADR 2 lists, not a promise that they are met, and nearly every setting can be changed so that the developer controls the outcome. The developer and the app that uses the package are responsible for what it is used for.

The [LICENSE](../../LICENSE) file is MIT. Its warranty and liability terms read:

> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Alternatives considered

### Not building it

Use the projects in section 1 directly, as section 2 says: serialize-error (P1) when the other side is your own code and nothing sensitive is involved; Sentry (P3) when you need errors grouped and alerted on; boom or http-errors (P4) when you only need a status-code error object; neverthrow or Effect (P5) if you already use them; Pino or LogTape redaction (P7) for what is logged. What you give up is the gap in section 1: one dependency-free library that gives an error a stable code, keeps public and private text apart, redacts both, limits the work, and carries a message id and a next step for translation.

### Other shapes the package could have taken

- **A hosted error tracker.** Not taken: Sentry's job is finding errors afterwards, not shaping what your user sees, and error-cap does not log, alert or store (ADR 7). Send `toLogProperties(error)` to Sentry or your log service; error-cap's fingerprint can group them.
- **Redaction in the logger only.** Not taken: Pino and LogTape redaction protect what is logged, not what is sent to a client. Keep theirs on; error-cap redacts its diagnostics on a best-effort basis, and theirs covers everything else you log.
