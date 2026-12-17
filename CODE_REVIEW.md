# Code review

A review answers one question: is this change correct, safe and maintainable enough to ship?
`npm run contract` has already checked formatting, types, tests, coverage, mutation score, packaging,
dependency advisories, secrets and code-scanning alerts, so a reviewer spends their attention on what a
tool cannot judge. Socket scores the version already published, so a new dependency is first scored
after it ships.

## Checklist

- **Behavior**: Does it do what the description says, including the unhappy paths?
- **Tests**: Would they fail if the behavior regressed? Prefer asserting outcomes over internals.
- **Public API**: Is any exported name, type or runtime behavior changing? The changeset must say
  so, and match [VERSIONING.md](VERSIONING.md).
- **Dependencies**: Is a new dependency justified? A shipped dependency with a critical or high Socket
  alert fails `SecuritySocket` once published; prefer writing the few lines yourself.
- **Shipped output**: No URLs, no minified code (`DistNoUrls`, `NoMinify` enforce this).
- **Exceptions**: Every waiver in `.repo-contract/exceptions/` needs a specific, honest reason.
- **Docs**: README and API docs reflect the change.

- **Privacy**: Does new output reach a client or a log without passing the redaction policy? `test/privacy.test.ts` must cover it.
- **Identity**: Is a code or class decided from message text? Classification uses explicit codes only.
- **Limits**: Does new input handling stay within `DEFAULT_LIMITS` and record what it cuts?
- **Runtimes**: No Node import, global or environment read outside `src/node/` and `src/docs/`.
