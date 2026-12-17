# Valibot adapter: Consume, Enhance, Replicate

Checked 2026-12-12. Shared research and defaults: [../../../CER.md](../../CER.md).

## Consume

- [Valibot issues](https://valibot.dev/guides/issues): each issue has `kind` (`schema`, `validation` or `transformation`), `type`, `expected`, `received`, `message`, optional `requirement` and optional `path` of items with a `key`. Verified from the docs on 2026-12-12; older 0.x releases used different field names and are not supported.
- [Valibot i18n](https://valibot.dev/guides/internationalization): `@valibot/i18n` and the `lang` config translate the message at validation time, in the process that validates. Taken: the idea that the issue `type` is the translation key. Left: coupling the language to the validator run. A server that validates once and answers readers in many languages, or a form that re-renders in another language without re-validating, needs the text chosen later, from the issue.
- The exact set of `type` strings Valibot emits was **not** enumerated; the table below covers the common ones and everything else falls back to `validation.invalid`. Re-check against the Valibot version in use before release.

## Enhance

- **Security:** Valibot's `message` and `received` can echo what the person typed, so they stay in diagnostics. The public error has the field path, a message id and the `requirement` (only a number, string or boolean).
- **Accessibility:** one message per field, placed by the field's path, in the reader's language, in plain words (GOV.UK: no "please", no "invalid").
- **Global best practice:** the same output works on the server and in the browser, because the package has no dependencies; the form can call `normalizeValibotIssues`, then `resolve`, then `fieldMessageMap` to fill `setCustomValidity` and an error summary.
- Default English text ships for the common types as `valibotMessages`; every id is replaceable and translatable through the same message map as every other error.

## Defaults

`valibotMessages` is English only. A missing language falls back along the reader's tags, then the default language, then English.

## Replicate

The valibot entry has nothing user-facing and keeps no metrics.

## Runtime and framework

- **Platform APIs:** the valibot entry uses none beyond the language.
- **Runs on:** Node 24 via `test/valibot.test.ts`; not tested elsewhere.
- **Framework coupling:** none; no `valibot` import. A form component that shows these messages is the app's choice.
- **Fallbacks:** unknown issue types use `validation.invalid`.
- **Limits:** `requirement` values that are regexes, dates or lists are not sent; a message that needs one cannot interpolate it.

Checked 2026-12-12 against src/valibot/index.ts.

Issue fields (`kind`, `type`, `input`, `expected`, `received`, `message`, `requirement`, `path`, nested `issues`) were checked on 2026-12-12 against valibot.dev/api/BaseIssue. `expected` can be null, `requirement` and `path` can be missing, and the parser reads each defensively. An issue `type` without a catalog entry resolves to `validation.invalid`.
