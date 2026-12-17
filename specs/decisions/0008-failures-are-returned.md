# ADR 8: `tryCatch` returns the failure instead of throwing it

## Status

Accepted

## Context

`throw` is how JavaScript works and costs no extra line. It also lets a failure pass through many functions unnoticed, with no type to say what can go wrong.

## Decision

`tryCatch` returns `[data, undefined]` or `[undefined, error]`, never rejects, and keeps synchronous work synchronous. With definitions passed in, the error's code is typed. `ok`, `err` and `fail` build the same pairs without throwing, and `all` and `match` read them. These live in `@maverickcer/error-cap/result`, which carries no code for reading thrown values: `fail` keeps a cause's type and code, never its message or stack, unless you pass `normalizeCause`.

## Consequences

The caller sees the failure where the call is made and can branch on a known code. The cost is one check at every call, and no automatic bubbling: to pass a failure up, you return it. A promise you start and do not return is not covered.

## Alternatives considered

Throwing was not chosen as the default: it lets a failure pass through many functions unnoticed, with no type to say what can go wrong (see Context).

Use `normalizeError` in your own `catch` block, at the one place you want to turn exceptions into typed errors.

```ts
try {
  await handle(request)
} catch (thrown) {
  return toClientError(normalizeError(thrown))
}
```
