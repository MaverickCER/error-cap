# ADR 2: The constraints, and the defaults that follow

## Status

Accepted

## Context

This ADR lists what outside rules, standards and attackers ask of the part of an application that handles errors, and the default error-cap sets because of each. It covers only what falls inside the boundary in ADR 1. Ids such as `R5` point to rows in [SOURCES.md](SOURCES.md); every page was read on 2026-12-14.

**How to read it.** Each default follows from the constraint beside it. Each can be changed when you have a legitimate reason, and the entry names the setting. Where there is none, the entry says so.

**What this ADR does not say.** It never says that error-cap, or an app that uses it, is compliant or certified. Whether a rule applies to you, and what it requires of you, is for you and your advisers. This is not legal advice.

### What a user is shown

| Constraint                                                                                                                                                      | What it asks                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| NIST SP 800-53 SI-11 (R11): give what is needed to correct the problem "without revealing information that could be exploited". CWE-209 (R9) names the failure. | A useful message that leaks nothing. |
| OWASP Error Handling Cheat Sheet (R4) and API8:2023 (R8): log detail on the server, do not return it, and do not send stack traces.                             | Two audiences.                       |
| RFC 9457 (R1 to R3): a standard problem body; the `type` URI identifies the problem; wrong-typed members are ignored; the body can leak information.            | A shape clients understand.          |
| WCAG 2.2 3.3.1 and 3.3.3 (R18, R19): say in text which item is wrong, and suggest a fix when one is known and safe to give.                                     | Errors a person can act on.          |

### What is written down

| Constraint                                                                                                                                                                                                           | What it asks                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| OWASP Logging Cheat Sheet (R5), CWE-532 (R10): keep passwords, tokens, keys, connection strings, card data and sensitive personal data out of logs. OpenTelemetry (R20) warns that exception messages may hold them. | Remove or mask before it is written.            |
| GDPR Art. 5(1)(c) and (f), 25(2), 32(1) (R12 to R15): no more personal data than needed, kept secure, by default.                                                                                                    | Minimum data, safe unless you choose otherwise. |
| PCI DSS 3.3.1 and 3.4.1 as described in PCI SSC FAQs (R16, R17): do not store sensitive authentication data after authorization; mask card numbers. The standard itself was not read.                                | Card data does not spread into error records.   |

### Failure and abuse

| Constraint                                                                                                                                                    | What it asks                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| OWASP Top 10 A10:2025 (R6): expect unusual conditions, handle them, and have a global exception handler.                                                      | Failure handling that does not itself fail. |
| OWASP API4:2023 (R7) asks for size limits on incoming data. The same care applies to a thrown value that came from outside.                                   | Bounded work.                               |
| A thrown value can be hostile: a getter that runs code, a proxy that throws, a key that changes a prototype. This is engineering judgement, not a cited rule. | Reading must not execute or pollute.        |
| Retrying too soon makes an outage worse.                                                                                                                      | Pass on the delay the source gave.          |

## Decision

The defaults follow the constraints under Context. Each can be changed when there is a legitimate reason, and each entry names the setting; where the package offers none, the entry says so.

### What a user is shown

| Constraint                                               | Default that follows                                                                                         | How to choose differently                                                      |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| NIST SP 800-53 SI-11 (R11)                               | The client gets your definition's message and next step, never the thrown message or the stack (ADR 5).      | Put a fact into `publicMessage`, `parameters` or `details` yourself.           |
| OWASP Error Handling Cheat Sheet (R4) and API8:2023 (R8) | `toClientError` and the HTTP helpers carry no diagnostics. `serializeError` leaves them out.                 | `serializeError(error, { diagnostics: true })`, for systems you control.       |
| RFC 9457 (R1 to R3)                                      | `toProblemDetails` builds it from the public part. `type` is `about:blank` until you give a base.            | `typeBase`, `instance`, and `status`, which you always choose.                 |
| WCAG 2.2 3.3.1 and 3.3.3 (R18, R19)                      | Field problems carry the field's path and message; each definition states a next step or says there is none. | Your own text and translations. Showing it accessibly is your interface's job. |

### What is written down

| Constraint                                                      | Default that follows                                                                                                                                                             | How to choose differently                                                                                                              |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| OWASP Logging Cheat Sheet (R5), CWE-532 (R10)                   | Values under sensitive keys, the app\'s `values` and listed formats are replaced (ADR 4). No thrown message is kept by default.                                                  | Add rules with `redaction`. There is no setting that turns it off.                                                                     |
| GDPR Art. 5(1)(c) and (f), 25(2), 32(1) (R12 to R15)            | Values under sensitive personal keys are hidden, nothing is sent anywhere, and serialized errors omit diagnostics. Text is not searched for personal data beyond listed formats. | `includeStack: false`, or `diagnostics: "authored"` or `"off"`, to keep less. `fail`, `guard` and `tryCatch` are `"authored"` already. |
| PCI DSS 3.3.1 and 3.4.1 as described in PCI SSC FAQs (R16, R17) | Values under keys named like card numbers or security codes are hidden. Digit runs that pass the check digit are replaced where seen, without promise.                           | Keep card data out of errors altogether. Redaction is a safety net.                                                                    |

### Failure and abuse

| Constraint                                                  | Default that follows                                                                                                                                                                                                                   | How to choose differently                                      |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| OWASP Top 10 A10:2025 (R6)                                  | `normalizeError` accepts any value; an unrecognised one becomes `CORE.UNKNOWN`. `tryCatch` never rejects.                                                                                                                              | The global handler is yours to add.                            |
| OWASP API4:2023 (R7) asks for size limits on incoming data. | Limits on depth, count, length, properties, parser runs and output size; what is cut is recorded (ADR 6).                                                                                                                              | `limits`. The secret search budget has no setting.             |
| A thrown value can be hostile                               | No getter or `toJSON` is run (properties are read through their descriptors, and the stack is left out when `name` or `message` is an accessor), dangerous keys are dropped, and a received payload becomes plain data, never a class. | None.                                                          |
| Retrying too soon makes an outage worse.                    | `retryable` is `"unknown"` unless a source said otherwise; `toHttpResponse` sends `Retry-After` when there is a delay.                                                                                                                 | `retry` on a definition or parser result; `retryAfter: false`. |

## Consequences

The defaults have these costs.

- **Redaction cannot be turned off.** There is no setting. Add rules with `redaction`. Redaction is a safety net for card data, not a substitute for keeping it out of errors, and the PCI standard itself was not read.
- **Output is limited.** Diagnostics stay out of client output and serialized errors unless asked for. The secret search budget has no setting.
- **Retry is unknown unless a source says.** `retryable` is `"unknown"` unless a source said otherwise.
- **Some parts are yours.** The global exception handler is yours to add, and showing an error accessibly is your interface's job.

### Subjects that do not apply

- **Sign-in and permissions.** error-cap authenticates and authorizes nothing.
- **Children, export controls, sector reporting.** error-cap processes none of these itself. If your product does, those rules reach your app.
- **Availability and durability.** Nothing is hosted or stored.

## Alternatives considered

Other default stances a reasonable person might pick, and how to reach each. These restate options the entries above already name.

- **Show more to the client.** Not taken: the client gets your definition's message and next step, never the thrown message or the stack. Put a fact into `publicMessage`, `parameters` or `details` yourself.
- **Carry diagnostics.** `serializeError(error, { diagnostics: true })`, for systems you control.
- **Keep less.** `includeStack: false`, or `diagnostics: "authored"` or `"off"`.
- **Hide less.** Not offered. There is no setting that turns redaction off.
- **Allow more work.** `limits` raises a bound where you trust your inputs; the secret search budget has no setting.
- **Change retry hints.** `retry` on a definition or parser result, or `retryAfter: false`.
