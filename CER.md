# error-cap: Consume, Enhance, Replicate

Checked 2026-12-11. Scope: the whole package (normalize, definitions, parsers, redaction, serialization, enrichment,
HTTP helper, and the Stripe, fetch, database and Standard Schema adapters). The Stripe, fetch, database, Standard Schema and Valibot adapters each have a
`CER.md` under `src/<name>/`. Items marked **unverified** were not confirmed from a primary source and
need a second check before a claim is made in the docs.

## Consume

What exists, what works, and what we take or leave.

| Competitor                                                                                                    | What it does well                                                                                                                                                                                          | What we take                                                                                                                     | What we leave                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [serialize-error](https://github.com/sindresorhus/serialize-error)                                            | Error to plain object and back; circular references become a `[Circular]` placeholder (its test suite).                                                                                                    | Same placeholder; same plain-object goal.                                                                                        | It copies whatever properties it finds, with no redaction, no public/diagnostic split and no size limits. An AggregateError request was open on its issue tracker.                                                                                                                        |
| [error-serializer](https://github.com/ehmicky/error-serializer)                                               | Recursive over `error.cause` and `AggregateError`; deserializes back to class instances.                                                                                                                   | Cause and aggregate recursion.                                                                                                   | Rebuilding class instances. Prototypes do not survive transport, and rebuilding them from untrusted input is the risk we avoid.                                                                                                                                                           |
| [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html) problem details                                       | The standard JSON error body for HTTP: `type`, `status`, `title`, `detail`, `instance`, extension members; media type `application/problem+json`; a member with the wrong type MUST be ignored.            | Our public body maps onto it (identity code to `type`, public message to `title`). Wrong-typed members are dropped, not trusted. | Putting the status in the error. The RFC puts `status` in the body; we keep status as the application's policy.                                                                                                                                                                           |
| [@hapi/boom](https://github.com/hapijs/boom) and http-errors                                                  | HTTP-shaped error objects with status-first factories.                                                                                                                                                     | Safe public body by default.                                                                                                     | Status as identity. A status alone is not evidence of a category or of retryability.                                                                                                                                                                                                      |
| [Effect](https://effect.website) tagged errors, [neverthrow](https://github.com/supermacro/neverthrow)        | Errors in the type signature.                                                                                                                                                                              | Typed definitions with stable codes.                                                                                             | A runtime or a Result wrapper. error-cap accepts any thrown `unknown` and works beside those libraries.                                                                                                                                                                                   |
| [Sentry linkedErrors](https://docs.sentry.io/platforms/javascript/configuration/integrations/linkederrors)    | Follows `cause` with a limit, default 5.                                                                                                                                                                   | A bounded cause walk; our default `maxCauseDepth` is also 5.                                                                     | Reporting to a service. Observability here is a callback only.                                                                                                                                                                                                                            |
| [OpenTelemetry exception attributes](https://opentelemetry.io/docs/specs/semconv/exceptions/exceptions-logs/) | `exception.type`, `exception.message`, `exception.stacktrace`; the message "may contain sensitive information"; the span form is deprecated in favor of logs.                                              | Diagnostics fields map one to one, and the message is redacted before it leaves.                                                 | Emitting telemetry. We expose a mapping only.                                                                                                                                                                                                                                             |
| [Standard Schema](https://github.com/standard-schema/standard-schema)                                         | Failure result has `issues`; each issue has `message` and optional `path` of `PropertyKey` or `{ key }` segments. One source showed `path` on the result in an older copy (**unverified** which versions). | Read `issues` and per-issue `path`; no validator dependency.                                                                     | Calling a validator.                                                                                                                                                                                                                                                                      |
| [Stripe errors](https://docs.stripe.com/api/errors)                                                           | Types `api_error`, `card_error`, `idempotency_error`, `invalid_request_error`; `code`, `decline_code`, `advice_code`, `param`, `doc_url`; 429 means back off.                                              | Mapping tables keyed on `type` and `code`.                                                                                       | Classifying by message. Checked 2026-12-12 against docs.stripe.com/api/errors and /error-handling: the current type list is the four above; authentication (401) and rate limits (429) are reported by HTTP status, so the parser maps `statusCode` as well as the older SDK type names.. |
| [TC39 Error.isError](https://tc39.es/proposal-is-error/)                                                      | Cross-realm native error check; Stage 4 (2025). Shipped in Firefox 138; V8 implemented it. Baseline status and WebKit shipping **unverified**.                                                             | Use it when present. Node 24 has it (checked here).                                                                              | Relying on it. Node 22 does not have it.                                                                                                                                                                                                                                                  |

Edge cases the competitors' trackers and docs point at, each covered by a test: circular `cause`, AggregateError
children, throwing getters, hostile proxies, primitives and `null` thrown, oversized messages, secrets inside messages,
connection strings with credentials.

Bloat avoided: no class hierarchy, no runtime dependency, no deserialization into prototypes, no HTTP framework types.

Wrap instead of write? No existing runtime- and framework-agnostic package covers redaction, bounded inspection and
versioned serialization together, so this is written here. Standard Schema is consumed by shape only.

## Enhance

- **Security:** public output is built from the definition, never from the thrown value. Diagnostics are opt-in for
  serialization; by default they keep no thrown message, and with `diagnostics: "full"` their text is unredacted apart from sensitive keys, the app's `values` and formats replaced without promise. No getter runs (properties are read through their descriptors; an accessor counts as absent), no `toJSON`, no prototype writes, null-prototype dictionaries,
  dangerous keys dropped and recorded. A custom redaction rule can only add protection, and a rule that throws redacts.
- **Accessibility:** public messages are plain language with a localization key and structured parameters, so the app
  can translate and present them. No message text is generated in the core.
- **Performance:** one bounded pass; a shared budget for properties, nodes, parser runs and characters searched for
  secrets; built-in patterns take time in proportion to the text.
- **Compliance:** does not apply beyond redaction; no claim of compliance is made. Defaults cite the sources above.
- **Durability:** schema version in every payload; version 1 is read and written; an unsupported version returns an
  explicit result and never a guess.
- **Idempotency:** the same input and options give a structurally equal result; nothing random or timed is generated.
- **Deduplication:** one definition registry per instance rejects duplicate code and version; one parser registry
  rejects duplicate ids.
- **Global best practice:** truncation is recorded (`truncated`) so a cut tree is never presented as complete.
- **Error detection:** on runtimes without `Error.isError` (Node 22), a native error with no own
  `message` is treated as error-like only if it has an own string `stack`.
- **Problem details:** a `toProblemDetails` helper for RFC 9457 in the HTTP entry.
- **Secret formats (read 2026-12-15):** the default rules of [gitleaks](https://github.com/gitleaks/gitleaks)
  (MIT) are consumed as data: `scripts/gitleaks-rules-sync.mjs` converts them from a pinned commit into
  `src/gitleaks-rules/gitleaks-rules.generated.ts` (220 of 222 rules converted; the file header lists the two left out and why).
  Each rule runs only when one of its keywords occurs in the text, and a rule that carries an entropy threshold
  keeps it. The hand-written provider prefixes stay for formats the rules read less strictly. gitleaks is a separate
  program, so the rules are generated into the package and no dependency is added. `--check` fails when the
  generated file differs from a fresh generation, and `--latest` reports whether upstream moved. Not consumed: its
  per-rule allowlists and stop words.

## Defaults

Calling `normalizeError(x)` with no options does the sensible thing: unknown fallback, sensitive keys hidden, stack frames kept in
diagnostics only, limits as in `DEFAULT_LIMITS` (cause depth 5, aggregate 50, string 2000 characters, serialized 64 KiB).
Defaults are the strictest safe values; each can be raised. No source is cited for the limit numbers other than Sentry's
cause limit; they are engineering choices and say so in the docs.

## Replicate

Nothing user-facing, so no A/B or conversion signal. The package emits no metrics and no network calls. It exposes a
callback (`hooks.onNormalized`) so an application can feed OpenTelemetry itself. By default the error it receives
keeps no thrown message; with `diagnostics: "full"` it can carry secrets and personal data.

## Runtime and framework (core)

- **Platform APIs:** none beyond the language. `Error.isError` is used only when present.
- **Runs on:** Node 22 and 24 (`test/` via vitest). Not tested on Cloudflare Workers, browsers or React Native.
- **Framework coupling:** none. Adapters are separate entries with no peer dependencies.
- **Fallbacks:** without `Error.isError`, an own string `stack` or `message` marks a value as error-like. No polyfill.
- **Limits:** a malicious proxy trap that never returns cannot be interrupted, and `Reflect.ownKeys` on a huge object is
  one unbounded allocation. A DOMException's `name` and `code` are prototype getters on the platform; only the `code` getter of the
  global `DOMException.prototype` is called, on the value, and it rejects any other receiver. Parsers are trusted in-process code.

Checked 2026-12-11 against src/normalize/normalize.ts, src/safe/safe.ts, src/redaction/redaction.ts, src/serialization/serialization.ts and src/definitions/definitions.ts.

## tryCatch, message ids, troubleshooting, locale fallback and the error report

Checked 2026-12-11. The `[data, error]` pair also draws on neverthrow, await-to-js, `Promise.try`, Promises/A+,
p-timeout and `AbortSignal.timeout`.

### Consume

| Source                                                                                                                                                                 | What it does well                                                                                                                                    | What we take                                                                                                                                                           | What we leave                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pair-returning `tryCatch` helpers                                                                                                                                      | `[data, error]` pair; sync stays sync; never rejects; thenable rules; abort and timeout.                                                             | The same call shapes and rules, so an app moving from such a helper changes only the error type.                                                                       | Its `ResultError` and `mapError`. error-cap returns a normalized error and identifies it through definitions and parsers. Its logger and registry are shared-internal. |
| neverthrow, Effect                                                                                                                                                     | Typed error channel.                                                                                                                                 | A typed code union in the return type.                                                                                                                                 | A new runtime or Result class.                                                                                                                                         |
| [FormatJS message descriptors](https://formatjs.github.io/docs/getting-started/message-declaration)                                                                    | A required `id`, an inline `defaultMessage` as the fallback, a translator `description`.                                                             | A required `messageId` per definition, the English text as the default, a translator note.                                                                             | Extraction by compiler plugin; a package has no build step to run it.                                                                                                  |
| [i18next](https://www.i18next.com)                                                                                                                                     | `fallbackLng`; a regional tag falling back to its language when `nonExplicitSupportedLngs` is on (**unverified** against current docs).              | Regional tag to language to default language.                                                                                                                          | Its runtime. error-cap only picks the text; the app's i18n can still format it.                                                                                        |
| [RFC 4647](https://www.rfc-editor.org/rfc/rfc4647) lookup, [Microsoft locale fallback](https://learn.microsoft.com/en-us/globalization/locale/fallback)                | Truncate subtags until a match, ending with the language alone. Microsoft notes truncation can pick poorly (es-MX to es instead of es-419).          | Lookup by truncation, with an optional explicit `fallbacks` table per locale to fix cases like es-MX.                                                                  | CLDR language-distance data; too large for a zero-dependency core.                                                                                                     |
| [GOV.UK error messages](https://design-system.service.gov.uk/components/error-message), [validation pattern](https://design-system.service.gov.uk/patterns/validation) | Say what went wrong and how to fix it; avoid "valid/invalid", "please" and "sorry"; show the correct format; a summary plus a message by each field. | Troubleshooting text states the action in plain words; the validation error carries each field path so the client can place the message by the field and in a summary. | Rendering. The client owns presentation.                                                                                                                               |
| Translation keys derived from the English text                                                                                                                         | Public keys derived from the English text, MF2 `{$name}` patterns.                                                                                   | Nothing at runtime. error-cap's `messageId` is a stable dotted id, which any i18n tool accepts; the English text is the default value.                                 | Deriving ids from text. An id must survive a wording change.                                                                                                           |

Edge cases covered by tests: a regional tag with no regional text, an unsupported language, an empty or hostile
`Accept-Language`, a catalog missing the default language, a placeholder that is not a declared parameter, a
translation that drops a placeholder, and an unregistered code.

### Enhance

- **Security:** messages and troubleshooting text are looked up by id and never built from thrown values. Only a
  value that fits its declared parameter type is interpolated.
- **Accessibility:** every error has plain-language troubleshooting with an action, and a validation error carries the
  path of each failing field.
- **Compliance:** does not apply; no compliance claim is made.
- **Coverage ("100% of errors"):** error-cap cannot prove that every possible throw is registered. It makes the gap
  visible instead: an error report per package from its definitions, a verifier that fails on a missing message id,
  troubleshooting text, translation or undeclared placeholder, and `CORE.UNKNOWN` for anything unregistered, with an
  optional hook to count them. Each package must run the verifier in its tests.
- **Typed errors:** the return type of `tryCatch` is the union of the codes its registered definitions and parsers can
  produce, plus the core codes. A registry passed as parsers cannot be typed, so the type widens to `string`.

### Design rules

- error-cap is one central error system. It never logs and has no transport; LogTape owns that. `toLogProperties(error)` returns flat properties to pass to a LogTape call.
- Every error is rich: identity, a `messageId`, troubleshooting for the reader, `fix` and `docs` for the developer, the real message and the stack in `diagnostics`, causes and aggregate children, and truncation records.
- Two audiences. The client gets `toClientError`: no stack, no real message. With a server message map the localized text replaces the id; without one the client gets the id. The server keeps the real message in diagnostics either way.
- Errors are for validation and user input too, not only for servers and bugs. The Valibot adapter turns issues into per-field messages in every supported language.
- Stack: read for native errors only, through V8's built-in getter. A user-defined `stack` getter is never called, and the stack is left out when `name` or `message` is an accessor, because the runtime would read it to build the text.

### Severity, groups, origin, fingerprint and the dev store

- **Level** uses LogTape's names (`trace` to `fatal`), so `logger[error.level](...)` and a transport filter work with no mapping. A definition sets it; otherwise it is derived (what a person did wrong is `info`, a likely transient problem `warning`, the rest `error`). `fatal` is always chosen by the owner, for example a failed refund.
- **Groups** are `package` or `package:feature`, named by the package in its definitions and extended by the consumer through the `groups` option (a list or a function of the definition). Up to 10 per error.
- **Origin** is the first stack frame outside `node_modules` and runtime internals (V8, Firefox and Safari formats), in diagnostics only. **Snippet** is 100 characters before and after the exact character at that line and column, redacted, with the character marked `⟦ ⟧` when rendered. error-cap reads no files: `withSnippet` takes the source text, and `@maverickcer/error-cap/node` (`attachSourceSnippet`) opens no file either: it shows the text your `read` function returns for the origin's path (a source-mapped original, or `undefined` for a path you will not show). In a production bundle the file is the bundle, so the snippet is mainly a development aid.
- **Fingerprint** is the code and version plus a hash of the snippet when known (stable across line shifts), else file and function; never the message. Unknown errors add their name and original code.
- **Store** (`createErrorStore`) is an in-memory list grouped by fingerprint with counts, filters by minimum level, group, code and category, and subscriptions. It sends nothing, keeps nothing across restarts, and reads a clock only if you pass one. Production counting stays with the log backend, queried by `fingerprint`, `level` and `groups` from `toLogProperties`.
- Competitor basis: Sentry groups by stack and message with fingerprint rules; error-cap groups by identity first, so a renamed message does not split a group. Not re-researched in this pass; Sentry's current grouping rules are **unverified**.

### Defaults

Default locale `en`. Troubleshooting action defaults to `contact-support` for definitions that give none, and the
unknown error says `We are having trouble completing that. Try again later. If it keeps happening, contact support.` Defaults can be replaced through the
catalog; no wording is hard-coded outside definitions.

### Replicate

Nothing user-facing; still no metrics. The error report is the replicable artifact: one JSON and one Markdown file per
package, generated, never hand-edited.

### Runtime and framework (tryCatch and the report)

- **Platform APIs:** `AbortController` only when the caller passes no signal and the work wants one (a stand-in signal
  otherwise); `setTimeout` only when `timeoutMs` is set.
- **Runs on:** Node, through `test/try-catch.test.ts` and `test/messages.test.ts`.
- **Framework coupling:** none.
- **Fallbacks:** no `setTimeout` gives `CORE.UNSUPPORTED_RUNTIME`; no `AbortController` uses a minimal signal.
- **Limits:** work started and not awaited cannot be caught; a translation tool's own plural rules are the app's.

Checked 2026-12-11 against src/try-catch/try-catch.ts, src/messages/messages.ts and src/report/report.ts.
