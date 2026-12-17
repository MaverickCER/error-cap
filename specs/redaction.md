# Redaction: the grammar of each family

`diagnostics: "full"` is unredacted text. The package hides only sensitive keys in structured data and the policy's
`values`. It also replaces a URL's user part and the formats under "shape" where it sees them; do not rely on that. The cases are in `redaction-corpus.json`; its `rule` names the family.

"Replaced" means the policy's `replacement` stands where the text was. A "line" ends at `\n`, `\r`, `U+2028`, `U+2029`
or the end of the text.

## Bounds

- One string: the first 65,536 characters are read. The rest is replaced.
- One error: 262,144 characters, 131,072 in diagnostics and 131,072 in everything else. A string that does not fit what
  is left is handled as cut text: in a public value it is replaced whole, and in diagnostics only read text is shown, up
  to 1,024 characters before the point where reading stopped.
- No clock is read.

## Structured data

A value is hidden whole, whatever its type, when its key is a sensitive name, its path matches `paths`, or
`shouldRedact` returns true or throws. Other strings are free text. A number that holds one of `values` is replaced.

A **sensitive name** is read as words (camelCase, snake_case, kebab-case, dots, spaces and brackets separate them). It
is a secret or personal field as listed in `src/redaction/redaction.ts` (password, token, API key, cookie, card number, email,
address and similar), or one of the policy's `keys`. A name that only says something about a secret, such as
`passwordPolicy`, `hasPassword` or `tokenCount`, is not sensitive.

## json

Free text that `JSON.parse` accepts and that starts with `{`, `[` or `"` is walked as structured data, to 32 levels;
anything deeper is replaced whole. Every string and number in it is free text. In a string written with an escape, a
match replaces the whole string. The known shapes and `values` also read the raw text.

## url

In a run that starts at `//` and ends at white space, everything from `//` to the last `@` is replaced. Where a password
ends is not looked for. A `file:///` run is left alone. In text the application wrote itself (its definitions' messages
and fixes), only a user and password that stand before the first `/`, `?` or `#` are replaced.

## shape

The known shapes, in any free text:

- private key blocks; JSON web tokens, also wrapped onto lines
- the provider formats in `PRIVACY.md` and the converted gitleaks rules, some of which read a key or a service name
  near the value
- `Bearer` and `Basic` values, Slack and Discord webhook paths
- email addresses, also written with `(at)` or `[at]`; IPv4 and IPv6 addresses; international phone numbers; US SSN
  numbers; IBANs; card numbers that do not start with 0 and pass the Luhn check

## value

Each of the policy's `values`, wherever it stands: as written, URL-encoded (with upper or lower case escapes, `+` or
`%20` for a space) and, for a value of 4 characters or more, in base64 and base64url of its UTF-8 bytes.
