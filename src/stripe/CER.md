# Stripe adapter: Consume, Enhance, Replicate

Checked 2026-12-11. Shared research and defaults: [../../../CER.md](../../CER.md).

## Consume

- [Stripe API errors](https://docs.stripe.com/api/errors): types, `code`, `decline_code`, `param`, `advice_code`, `doc_url`; 429 means back off.
- The official `stripe` SDK exposes the same fields on its error objects (`type` such as `StripeCardError`, `rawType`, `code`, `decline_code`, `param`, `requestId`, `statusCode`). Field names for the SDK were **not** re-verified against the current SDK source; the parser reads them structurally and the tests use fixtures of both shapes (SDK error and raw `{ error: {...} }` body).
- No `stripe` import: structural input only.

## Enhance

- **Security:** public text is fixed per mapped identity; `message`, `payment_intent`, `request_log_url` and card details stay in diagnostics, redacted. `param` is public only when it looks like a plain field name.
- **Accessibility / Performance / Durability / Idempotency / Deduplication:** as in the package note.
- **Compliance:** does not apply. No card data is read beyond `last4`-style fields, which are not read at all.
- **Global best practice:** `idempotency_error` maps to a conflict that is not retryable. A rate-limit type is the only case marked retryable, because Stripe documents backoff for 429. Unknown codes stay `CORE.UNKNOWN` with the provider and original code preserved.
- A consumer maps a Stripe code to its own definition with the `overrides` option, so the app keeps its own `PAYMENT.*` identities.

## Defaults

No options needed. `overrides`, `id` and `priority` (default 100) are optional.

## Replicate

The stripe entry has nothing user-facing and keeps no metrics.

## Runtime and framework

- **Platform APIs:** the stripe entry uses none beyond the language.
- **Runs on:** Node 24 via `test/adapters.test.ts`; not tested elsewhere.
- **Framework coupling:** none; no `stripe` peer dependency.
- **Fallbacks:** the stripe entry needs none.
- **Limits:** only the types and codes in the mapping table are named; anything else is preserved as unknown. The table was written from the docs above and must be re-checked when Stripe adds codes.

Checked 2026-12-11 against src/stripe/index.ts.
