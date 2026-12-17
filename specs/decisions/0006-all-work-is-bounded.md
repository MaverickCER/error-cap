# ADR 6: All work is bounded, and what is cut is recorded

## Status

Accepted

## Context

The whole error helps most when debugging. A hostile or broken value can be endless: a cause that points to itself, an array of a million errors, a message of many megabytes. Error handling must not become the second failure.

## Decision

Every pass has limits on depth, count, length, properties, parser runs and output size. An array longer than the property budget that is left (`maxInspectedProperties`) is cut before its elements are listed, at the top level and in `cause`, and the cut is recorded as `property-limit`. A limits option that `resolveLimits` rejects, or an options accessor, is ignored: `normalizeError` uses the defaults and records `inspection-failed` at `options`. Anything dropped is listed in `truncated`, so a cut error is never read as a whole one. A public value that could not be searched for secrets from end to end is replaced, not shown in part.

## Consequences

Time and memory stay predictable. The cost is that deep or large errors lose their tail, and a very long public field is hidden whole.

## Alternatives considered

Keeping the whole error, however large, was not chosen: a hostile or broken value can be endless, and error handling must not become the second failure (see Context).

Raise a limit where you know your inputs are trusted and large.

```ts
normalizeError(thrown, { limits: { maxStringLength: 20_000, maxCauseDepth: 10 } })
```

The defaults are in [limits.ts](../../src/limits.ts). The total budget for searching text for secrets is fixed and has no setting. If you need a very large payload in full, store it yourself and put its id in the error.
