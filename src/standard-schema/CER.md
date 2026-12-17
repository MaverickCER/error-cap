# Standard Schema adapter: Consume, Enhance, Replicate

Checked 2026-12-11. Shared research and defaults: [../../../CER.md](../../CER.md).

## Consume

- [Standard Schema V1](https://github.com/standard-schema/standard-schema): a failure result holds `issues`; each issue has `message` and optional `path`, whose entries are a property key or `{ key }`.
- Read by shape only. No validator is imported or called. The older copy that put `path` on the result was **not** supported.

## Enhance

- **Security:** issue messages are validator text and may echo user input, so they go to diagnostics only. Public output has a fixed message and the issue paths.
- **Global best practice:** all issues are kept up to `maxValidationIssues`, with a `validation-issues` truncation record beyond it; malformed issues are skipped and counted.
- Path segments: strings, numbers, symbols (as text) and `{ key }`.
- Other facets: see the package note.

## Defaults

`createStandardSchemaParser()` has no required options.

## Replicate

The standard-schema entry has nothing user-facing and keeps no metrics.

## Runtime and framework

- **Platform APIs:** the standard-schema entry uses none beyond the language.
- **Runs on:** Node 24 via `test/adapters.test.ts`; not tested elsewhere.
- **Framework coupling:** none.
- **Fallbacks:** the standard-schema entry needs none.
- **Limits:** vendor-specific extra issue fields are not read.

Checked 2026-12-11 against src/standard-schema/index.ts.
