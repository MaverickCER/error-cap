# Data handling

This describes what error-cap does with data that passes through it. It is a technical description, not legal advice and not a statement that any law is or is not met. Whether your use is lawful depends on what you collect, why, where you send it and what you tell people; decide that with your own counsel.

## What error-cap does not do

- It sends nothing anywhere. No network, no files (`@maverickcer/error-cap/node` shows only the text your own `read` function returns, and the `error-cap docs` and `error-cap report` commands read and write the files you name), no telemetry, no logging.
- It reads no environment variables and no clock unless you pass one.
- It keeps nothing across restarts. `createErrorStore` is in memory and bounded (`maxEntries`, default 200).

## Where data can appear

| Output                                    | Contains                                                                                                                                            | Personal data                                                                                                                                                                                                                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `toClientError`, `toProblemDetails`       | only the fields listed under [What a client receives](#what-a-client-receives)                                                                      | Only declared parameters and field paths come from your code's values                                                                                                                                                                                              |
| `toHttpResponse`                          | the public block, retry advice and the correlation id                                                                                               | No other context, groups, causes, diagnostics                                                                                                                                                                                                                      |
| `serializeError`                          | public block; diagnostics only when `diagnostics: true`                                                                                             | Diagnostics and context are redacted on a best-effort basis                                                                                                                                                                                                        |
| `toLogProperties`                         | code, level, groups, fingerprint, origin, snippet, the message, stack, fix and metadata from diagnostics, and a bounded list of causes and problems | Redacted again for an error this library did not build. Line breaks and control characters in every string are written as escapes (`\n`, `\u2028`, `\u001b`), so error text cannot start a log line of its own. Send it to your own logger only, never to a client |
| `NormalizedError.diagnostics` (in memory) | developer text, thrown type, code, stack frame lines and origin; the thrown message and values only with `diagnostics: "full"`                      | Keep it server side                                                                                                                                                                                                                                                |

## What a client receives

Client output holds only the fields listed here. A value from your code appears only where the definition declares it.

- `code`, the message id, and the definition's own message and troubleshooting.
- Retry advice: the `retryable` flag and a delay of at most a year. A `reason` stays on the server.
- A correlation id of at most 128 characters, from the context you attach.
- Declared parameters. A definition gives each one a type: `boolean`, `integer` or `number` (magnitude under 10^12 unless it declares bounds), `date` (ISO 8601), `enum` (listed texts) or `text`. A value that does not fit is left out. Text declared `{ type: "text", reason }` is cut to its `maxLength`, has control characters removed, and is published as given.
- Field problems: a path of identifier segments and array indexes (any other segment is `?`) and a code from `PROBLEM_CODES`. An identifier-shaped key is published, so do not key a validated record by personal values.

Every field by name. A field with nothing to say is left out or empty.

- Client error: `code`, `category`, `message`, `messageId`, `parameters`, `troubleshooting`, `fields`, `retry`, `correlationId`
- HTTP body: `schemaVersion`, `identity`, `category`, `level`, `groups`, `public`, `retry`, `context`, `causes`
- HTTP body public block: `message`, `messageId`, `troubleshooting`, `parameters`, `fields`
- HTTP body identity: `namespace`, `code`, `version`
- Problem details: `type`, `title`, `status`, `detail`, `instance`, `code`, `category`, `messageId`, `nextStep`, `parameters`, `errors`, `retryAfterSeconds`, `retryable`

In an HTTP body, `context` holds the correlation id only and `causes` is empty. `groups` is always empty.

What your own response code passes to a mapper (`values`, `instance`, `extensions`, `titles`, a message catalog) is added to the response as you give it.

`deserializeError`, `rebuildError` and `fromProblemDetails` apply the same rules to what they read back: the text comes from your definition, and only declared parameters and field problems are kept.

## What logs keep

By default an error keeps no thrown message. A parser keeps a name it read from the thrown value (a parameter, column, constraint or field path) only when it is an identifier or a dotted path; any other shows as `?`. `diagnostics: "authored"`, the default, holds the text your definitions and calls wrote, the thrown type and code, and stack frame lines. A stack whose message cannot be told apart from its frames is left out. One case cannot be told apart: if your code shortens `message` after the stack was built, a removed line that looks like a frame can stay in the stack. `diagnostics: "full"` adds the thrown message and values.

`diagnostics: "full"` is unredacted text. Treat it as holding secrets and personal data. The package hides only sensitive keys in structured data and the `values` you pass. It also replaces a URL's user part and a listed set of token and number formats where it sees them; do not rely on that.

`containsSecret` is true when the text holds a listed format or one of your values; false is not proof.

## Redaction of diagnostics and context

Redaction cannot be switched off. The cases are in `redaction-corpus.json` (`@maverickcer/error-cap/redaction-corpus.json`, run with `redactionCases` from `@maverickcer/error-cap/conformance`), and the exact grammar of each kind is in `specs/redaction.md`.

- **Structured data:** under a sensitive key the whole value is replaced, whatever its type: secrets (password, token, api key, cookie, card number, iban and similar) and personal fields (email, phone, address, postal code, first/last/full name, date of birth, IP address, national id, passport, coordinates). A name that only says something about a secret, such as `passwordPolicy` or `hasPassword`, stays readable. Free text that is JSON is read the same way.
- **URLs:** everything from `//` to the last `@` in a run without white space.
- **Formats in free text:** private keys, Bearer and Basic values, JWTs, webhook paths, the token formats below, email addresses, IPv4 and IPv6 addresses, international phone numbers, US SSN format, IBANs and Luhn-valid card numbers. Most are found by their own shape; some of the listed rules read a key or a service name near the value, and nothing is promised about them.
- **Your own secrets:** `createRedactionPolicy({ values })` hides each value as written, URL-encoded and in base64. `patterns` adds your own formats.
- The built-in key names are English. Add your own `keys` for other languages; they may use any script. Your rules (`keys`, `paths`, `patterns`, `values`, `shouldRedact`) only add protection. A rule that throws redacts the value.
- Source snippets and stack origins pass through the same redaction.
- `containsSecret(text, policy)` says whether redaction would replace anything. A false answer is not a promise that the text holds no secret.
- `details` given to `create`, `fail` or a parser is kept as `diagnostics.metadata` and never reaches a client. Placeholders in `diagnostics.message` and `diagnostics.fix` are filled from redacted values.
- `fail` and `guard` keep a thrown value's type name and, when it is shaped like one, its `code`; no stack unless a `normalizeCause` reads it.
- A snippet that would start inside a private key, or more than 65,536 characters into an unbroken run, is replaced whole.
- `attachSourceSnippet` opens no file: you pass `read`, and it decides which paths are shown.

## Token formats recognised

| Issuer               | Found by prefix                                                 |
| -------------------- | --------------------------------------------------------------- |
| GitHub               | `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`           |
| AWS                  | access key ids: `AKIA`, `ASIA`, `ABIA`, `ACCA`, `A3T`           |
| Google               | `AIza`, `ya29.`, `GOCSPX-`                                      |
| Slack                | `xox…-`, `xapp-`, webhook paths under `hooks.slack.com`         |
| npm                  | `npm_`                                                          |
| GitLab               | `glpat-`, `gldt-`, `glrt-`                                      |
| Stripe               | `sk_`, `rk_`, `pk_` with `live`, `test` or `prod`, and `whsec_` |
| OpenAI and Anthropic | `sk-`                                                           |
| SendGrid             | `SG.` with two dot-separated parts                              |

On top of the table, 220 of 222 default rules of [gitleaks](https://github.com/gitleaks/gitleaks/blob/5f6ec56cfa6f8c67648d863582c7ae2f206d5c1c/config/gitleaks.toml) (MIT, pinned commit, read 2026-12-15) run on every string. They are generated into the package, so nothing is fetched at run time. A rule runs only when one of its keywords occurs in the text, and a rule that has an entropy threshold keeps it. Issuers change formats, and new ones appear.

## What redaction cannot do

`diagnostics: "full"` text is unredacted apart from what is listed above, and that list is best effort:

- It does not promise to find a secret by the words around it. `password=hunter2` in a message stays as written. Pass your secrets as `values`, or keep them in structured data under a sensitive key.
- It reads text as written: an encoded, look-alike or split form of a secret is not decoded.
- It cannot recognise names, street addresses or free-text sentences.
- It can hide ordinary text that looks like a listed format. A long run of numbers, such as a JSON pointer made of array indexes, can pass the card check by chance. A run that starts with 0 is not read as a card.
- It does not inspect what your own code logs. If you log the value you caught, instead of the normalized error, none of this applies to it.
- `toLogProperties` copies an error's fields, with line breaks and control characters written as escapes (a literal backslash is not doubled, so a text that already holds `\n` as two characters reads the same as one that holds a line break). They are redacted when `normalizeError`, `tryCatch` or `deserializeError` builds the error, so an error object you assemble by hand is not.
- Your own `patterns` run as you wrote them. A slow one slows every error.

Keep personal values out of error messages in the first place, pass identifiers instead of values, and give the policy your own `values`, `keys` or `patterns` for fields specific to your product (for example `{ keys: ["customerNote"] }`).

## Long text

Length never decides whether something is a secret. These limits bound the work:

- Up to 65,536 characters of a string are read, and 262,144 across one error: 131,072 in diagnostics and 131,072 in everything else. Text past a limit is not kept.
- A longer string is recorded as `incomplete-scan` in `truncated`, and a diagnostic shows only searched text, stopping at least 1,024 characters before the point where the search ended.
- A secret longer than 1,024 characters that runs past the end of the searched part may not be recognised, and its start may then appear in a diagnostic.
- A public block this library built is copied as it is when serialized: redaction does not read it. Declared text is published as given.
- An array longer than the property budget that is left is cut before its elements are read, in the thrown value and in `cause`, and recorded as `property-limit`.
- The result is shortened to `maxStringLength` after redaction, and recorded as `string-length`.

## Recommended settings

- Send clients only `toClientError` output.
- Serialize with diagnostics only to systems you control and have a retention rule for.
- Leave `includeStack` off where stacks leave your servers.
- Give the store a small `maxEntries` in production, or use it in development only.
