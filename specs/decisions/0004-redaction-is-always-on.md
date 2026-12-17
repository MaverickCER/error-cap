# ADR 4: Redaction is always on, and it hides by shape and name

## Status

Accepted

## Context

An error message is where a password, a card number or an email address most often leaks. It is also the best clue a developer has. Hiding too much makes errors useless to debug. Hiding too little puts secrets into logs.

## Decision

Client output does not rest on redaction (see ADR 5). By default an error keeps no thrown message: `normalizeError`, like `tryCatch` and `fail`, uses `diagnostics: "authored"`. When an error is built, values under sensitive key names in structured data, the app's `values` and `patterns`, and a listed set of formats known by shape are replaced, and no setting turns that off. Text is not otherwise searched. Only the match is replaced, or the whole value under a sensitive key. Length alone never marks something as secret, and there is no guessing from how random a string looks. Your own rules can only hide more.

## Consequences

`diagnostics: "full"` is unredacted text. The package hides only sensitive keys in structured data and the `values` you pass. It also replaces a URL's user part and a listed set of token and number formats where it sees them; do not rely on that. No rule finds a secret by a name written beside it, and encoded text is not decoded.

The costs are real. A secret in free text that has no listed format stays. A harmless value can be hidden because it looks like a card number or an address, and you cannot bring it back through error-cap. [PRIVACY.md](../../PRIVACY.md) lists what is recognised and what is not.

## Alternatives considered

A switch that turns redaction off, or guessing secrets from how random a string looks, were not chosen: a switch gets left on in production, and guessing hides ordinary ids and still misses passwords made of words (see Consequences).

- To hide more: `createRedactionPolicy({ keys, paths, patterns, shouldRedact })`, passed as `redaction`. This is open because it can only hide more, so it cannot leak anything.
- To see a value that was hidden: there is no setting. Log the value you caught with your own logger, under your own rules for that data. Why not: a switch that turns redaction off gets left on in production.

```ts
const redaction = createRedactionPolicy({ keys: ["customerNote"] })
normalizeError(thrown, { redaction })
```
