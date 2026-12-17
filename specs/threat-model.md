# error-cap: threat model

error-cap protects three things: secrets and personal data that sit inside failures, the identity an app branches on,
and the app's ability to keep running while it handles a failure.

## Who can influence its input

| Source                                                                                              | Trusted                                      |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Text and fields of a thrown value, including anything a remote caller or upstream service put there | no                                           |
| A serialized error read back with `deserializeError`                                                | no                                           |
| Request headers (`Accept-Language`)                                                                 | no                                           |
| Definitions, parsers, redaction patterns, hooks, `read`                                             | yes: in-process code of the app or a package |

"Test" names the files in `test/` that attack the control. `test/threat-model.test.ts` reads the "Test links" list below and fails when a threat has no link or a linked title is missing from its file.

## Threats

| #   | Threat                                                                                                                                 | Control                                                                                                                                                             | State                                                           | Test                                   |
| --- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------- |
| 1   | An upstream body that carries a registered code gets its own values published                                                          | publish `fields` and `parameters` only from `create` or a parser                                                                                                    | holds                                                           | `threat-publish`                       |
| 2   | A definition from another entry or copy is rejected, so errors degrade to `CORE.UNKNOWN` or setup throws                               | cross-copy brand                                                                                                                                                    | holds                                                           | `threat-publish`, `threat-adapters`    |
| 3   | A thrown message reaches a client                                                                                                      | public text from definitions only                                                                                                                                   | holds                                                           | `threat-publish`                       |
| 4   | A thrown message or stack reaches a log from a library error                                                                           | `fail` is "authored"                                                                                                                                                | holds                                                           | `threat-publish`                       |
| 5   | A secret reaches diagnostics, logs or a serialized error                                                                               | redaction when built: sensitive keys, the app's values and formats known by shape; full diagnostics is otherwise unredacted                                         | holds, within the limits below                                  | `threat-input`                         |
| 6   | A getter, proxy or `toJSON` runs code or throws                                                                                        | own-data reads through descriptors: an accessor counts as absent and is never run; the stack is left out when `name` or `message` is an accessor; failures recorded | holds                                                           | `threat-input`                         |
| 7   | A crafted key changes a prototype                                                                                                      | null-prototype records, unsafe keys dropped                                                                                                                         | holds                                                           | `threat-input`                         |
| 8   | A huge or circular value exhausts time or memory                                                                                       | limits and truncation records; an array longer than the property budget is cut before its elements are listed, at the top level and in `cause`                      | holds                                                           | `threat-input`                         |
| 9   | A forged stack names a file and the snippet reads it                                                                                   | `read` passed in and confined by the app                                                                                                                            | holds                                                           | `threat-adapters`                      |
| 10  | A forged serialized payload rebuilds a class                                                                                           | plain data only; unsupported version refused                                                                                                                        | holds                                                           | `threat-input`                         |
| 11  | A catastrophic custom pattern stalls every error                                                                                       | the library's own patterns are linear; a custom pattern is the app's code                                                                                           | holds for the library's patterns; accepted for a custom pattern | `threat-input`                         |
| 12  | Text posing as a stack frame forges an origin                                                                                          | frames read only after the message                                                                                                                                  | holds                                                           | `threat-input`                         |
| 13  | A line break in a message forges a log line                                                                                            | `toLogProperties` writes line breaks, control characters, U+2028 and U+2029 as escapes in every string it returns                                                   | holds                                                           | `threat-input`, `log-escaping`         |
| 14  | A problem `extensions` member overwrites a standard one                                                                                | reserved names throw                                                                                                                                                | holds                                                           | `threat-publish`                       |
| 15  | An upstream body shaped like a `NormalizedError` is returned with `err` and its text, `parameters`, `fields` or secrets reach a client | mappers publish only built errors; `isNormalizedError` is a shape test; `deserializeError` does not mark                                                            | holds                                                           | `threat-publish`                       |
| 16  | The same object reaches a log unredacted                                                                                               | `toLogProperties` redacts and bounds an unbuilt error                                                                                                               | holds                                                           | `threat-publish`                       |
| 17  | A secret with no known shape is filled into a message, so its telling name is lost before redaction                                    | placeholders filled only from already redacted records                                                                                                              | holds                                                           | `threat-input`                         |
| 18  | A driver puts a value in `error.code` of a cause                                                                                       | code grammar outside `"full"`                                                                                                                                       | holds                                                           | `threat-input`                         |
| 19  | `context`, causes or child errors reach a client through `toHttpResponse`                                                              | the body keeps only the public block, retry and correlation id                                                                                                      | holds                                                           | `threat-publish`                       |
| 20  | A remote problem body's `detail` is copied into a local error                                                                          | `fromProblemDetails` takes text from local definitions only                                                                                                         | holds                                                           | `threat-publish`                       |
| 21  | A secret leaves through some output path: JSON, `String`, `inspect`, `structuredClone`, serialization, client, log or problem output   | redaction when built; every output reads the redacted record                                                                                                        | holds                                                           | `threat-classes`                       |
| 22  | Error text tells a caller whether a user or record exists                                                                              | public text comes from definitions, never from the thrown message                                                                                                   | holds                                                           | `threat-classes`                       |
| 23  | A look-alike object with a registered code, or a value with a provider's `type`, is taken for a real error                             | brand and built mark; the Stripe parser needs a Stripe-only field; public text is local                                                                             | holds                                                           | `threat-classes`, `adapter-strictness` |

## What it does not protect against

- A secret with no known shape and no telling name, and most names and street addresses.
- A secret that starts inside the last 1,024 characters of the searched part (65,536 characters, or what is left of the 131,072 for that side of the error): a diagnostic never shows the end of the searched part, and a public value longer than the searched part is replaced.
- A proxy trap or parser that never returns.
- Declared parameters, above all `text` ones, and identifier-shaped field paths that the app itself fills with personal data.
- An app that copies fields of an unbuilt object into its own `fail` call, or that reads `error.public` of an unbuilt
  object and sends it itself. In-process code can also set the built mark; in-process code is trusted.

## Test links

Each line is `threat number | file | describe title`.

- 1 | test/threat-publish.test.ts | threat 1: details of a foreign value with a registered code are not published
- 2 | test/threat-publish.test.ts | threat 2: a definition from another copy or a spread is judged by its brand
- 3 | test/threat-publish.test.ts | threat 3: a thrown message never reaches a client
- 4 | test/threat-publish.test.ts | threat 4: a library error keeps no thrown message or stack
- 5 | test/threat-input.test.ts | threat 5: secrets do not reach diagnostics, logs or serialized errors
- 6 | test/threat-input.test.ts | threat 6: getters, proxies and toJSON never run
- 7 | test/threat-input.test.ts | threat 7: a crafted key does not change a prototype
- 8 | test/threat-input.test.ts | threat 8: huge and circular values are bounded
- 9 | test/threat-adapters.test.ts | threat 9: the source snippet reads only what the app's reader returns
- 10 | test/threat-input.test.ts | threat 10: a forged serialized payload becomes plain data only
- 11 | test/threat-input.test.ts | threat 11: the library's own patterns run in linear time (a custom pattern is the app's code)
- 12 | test/threat-input.test.ts | threat 12: text posing as a stack frame forges no origin
- 13 | test/threat-input.test.ts | threat 13: a line break in a message cannot forge a log line
- 14 | test/threat-publish.test.ts | threat 14: problem extensions cannot overwrite a standard member
- 15 | test/threat-publish.test.ts | threat 15: an object shaped like a normalized error is not published
- 16 | test/threat-publish.test.ts | threat 16: an unbuilt error is redacted and bounded again before it is logged
- 17 | test/threat-input.test.ts | threat 17: a placeholder is filled once, from redacted values only
- 18 | test/threat-input.test.ts | threat 18: a driver value in a cause code stays inside the code grammar
- 19 | test/threat-publish.test.ts | threat 19: the http body keeps only the public block, retry and correlation id
- 20 | test/threat-publish.test.ts | threat 20: a remote problem body's detail is never copied into a local error
- 2 | test/threat-adapters.test.ts | threat 2 and brand forgery: look-alike objects are not definitions
- 21 | test/threat-classes.test.ts | threat 21: a secret leaves through no output path
- 22 | test/threat-classes.test.ts | threat 22: error text cannot tell whether a record exists
- 8 | test/redaction-time.test.ts | reading costs time in line with the length of the text
- 6 | test/stripe-advice-and-domexception.test.ts | a native DOMException is cancellation or timeout
- 23 | test/threat-classes.test.ts | threat 23: adapter and brand spoofing publishes only local text
- 6 | test/accessor-safety.test.ts | reading never runs an accessor
- 8 | test/large-arrays.test.ts | a huge array is cut before it is walked
- 13 | test/log-escaping.test.ts | toLogProperties escapes line breaks and control characters
- 13 | test/output-injection.test.ts | a multi-line message cannot add a heading or a table row to an error page
- 23 | test/adapter-strictness.test.ts | stripe parser needs a real Stripe shape, not only a type string
