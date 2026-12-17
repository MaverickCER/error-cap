# ADR 7: error-cap does not log, send or store

## Status

Accepted

## Context

One package that catches, records and reports errors is quicker to adopt. It also has to open connections, hold keys, pick a logging library and decide where your data goes.

## Decision

error-cap turns a thrown value into a safe, typed error and hands it back. At run time it makes no network calls, writes no files and reads no environment variables. The only store it offers is an optional list in memory. Two Node parts touch files: the `error-cap docs` and `error-cap report` commands, build steps, edit comments in your code and write the catalog files. `@maverickcer/error-cap/node` opens nothing: you pass the function that reads. `@maverickcer/error-cap/tooling` holds the pure planning and argument-parsing code behind those commands; it imports nothing from Node.

## Consequences

It runs anywhere, has no runtime dependency and cannot leak data to a place you did not choose. The cost is that you write one wiring step, and without it an error is seen by nobody.

## Alternatives considered

One package that catches, records and reports errors was not chosen: it would have to open connections, hold keys, pick a logging library and decide where your data goes (see Context).

Connect your logger or tracker once.

```ts
const normalizer = createNormalizer({
  hooks: {
    onNormalized: (error) => logger[error.level](error.identity.code, toLogProperties(error)),
  },
})
```

For alerts, grouping across servers and history, send these fields to a logging or error tracking service.
