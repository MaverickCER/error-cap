# ADR 5: Public text comes from your definitions, never from the thrown value

## Status

Accepted

## Context

The thrown message often says exactly what went wrong. It can also name a table, a file path, another customer or a provider's internal state.

## Decision

An error has two parts. The public part is built from a definition: its message, a message id and a next step. The diagnostic part is for the server. `toClientError`, `toHttpResponse` and `toProblemDetails` use only the public part, and publish only errors this library built; any other object of the same shape, a deserialized one included, is published as `CORE.UNKNOWN`.

Client output is default-deny. It holds only: the code, the message id, the definition's message and troubleshooting, retry advice (flag and delay), a bounded correlation id, declared parameters and field problems. No pattern decides this.

- A definition declares each public parameter with a type: `boolean`, `integer` or `number` (magnitude under 10^12 unless it declares bounds), `date` (ISO 8601), `enum` (listed texts) or `text` with a `reason`. A value that does not fit is left out.
- A field problem is a path of identifier segments and array indexes (any other segment is `?`) and a code from a listed set.
- There is no free public record and no replacement message. `details` is server-side metadata.
- `deserializeError`, `rebuildError` and `fromProblemDetails` rebuild the public part from a definition by the same rules.
- A definition written for maintainers shows the client one generic sentence and publishes no values.

## Consequences

Client output holds only the fields listed above. A value from your code appears only where the definition declares it. The cost is that an error you have not defined tells the user very little, every useful message is one you write, each public value needs a declaration, and a payload from another service needs the definitions that describe it (`definitions` option).

Declared `text` is published as given. Declaring it is a statement that this text may reach a client.

## Alternatives considered

A free public record with secrets recognised and removed was not chosen: it makes client safety depend on recognising every secret in free text. A replacement message per occurrence was not chosen for the same reason. To tell the user more, declare a parameter:

```ts
throw exportTooLarge.create({ parameters: { limit: 500 } })
```

Diagnostics can travel between your own services with `serializeError(error, { diagnostics: true })`.
