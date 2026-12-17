# ADR 3: An error is known by its code, never by its message

## Status

Accepted

## Context

Most thrown values carry no stable code, only a message. Reading the message would name more errors with no work from you. But a message changes with a library release, a language setting or a fixed typo, and some messages hold text a user typed. An app that decides what to tell someone from that text can be wrong without any sign.

## Decision

Every error has a code of the form `NAMESPACE.CODE` and a version. It comes from a definition you register, from a parser that reads a provider's own code or status, or from the built-in `CORE` set. Anything else is `CORE.UNKNOWN`. The core never classifies by message text.

## Consequences

A code survives rewording and translation, so grouping, dashboards and `if` statements keep working. The cost is up-front work: until you define a failure or add an adapter for its source, it is reported as unknown, with a general message.

## Alternatives considered

Reading the message names more errors with no work from you. It was not chosen as the default: a message changes with a library release, a language setting or a fixed typo, and some messages hold text a user typed. To get message-based mapping:

Write a parser. It may read anything on the value, the message included, and map it to one of your definitions. That choice is then yours and visible in your code.

```ts
const bySentence: ErrorParser = {
  id: "app:legacy-mailer",
  priority: 10,
  match: (input) => input instanceof Error && input.message.startsWith("Mailbox full"),
  parse: () => ({ definition: mailboxFull }),
}
normalizeError(thrown, { parsers: [bySentence] })
```
