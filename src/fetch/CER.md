# Fetch and HTTP adapter: Consume, Enhance, Replicate

Checked 2026-12-11. Shared research and defaults: [../../../CER.md](../../CER.md).

## Consume

- [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html): a 4xx or 5xx response is a value, not a thrown error, so it has its own entry point.
- Node's undici reports connection failures as a `TypeError` whose `cause.code` is a system or undici code (for example `ECONNREFUSED`, `UND_ERR_CONNECT_TIMEOUT`). The message `fetch failed` is never used. The exact undici code list was **not** re-verified here; the table is small and fixture-tested.

## Enhance

- **Security:** headers are never copied except `retry-after`; request URLs are never read.
- **Global best practice:** the status is kept as diagnostic metadata only. It never sets category or retryability. `Retry-After` (seconds or HTTP date, supplied by the caller's header map) sets `retryAfterMs` and leaves `retryable` unchanged.
- The response body, when the caller supplies a parsed one, is normalized through the caller's normalizer, so Stripe and custom parsers apply.
- Other facets (accessibility, performance, durability, idempotency, deduplication, compliance): see the package note.

## Defaults

`normalizeHttpResponse(response)` with no normalizer uses a default one.

## Replicate

The fetch entry has nothing user-facing and keeps no metrics.

## Runtime and framework

- **Platform APIs:** none; takes a plain descriptor, never `Response`.
- **Runs on:** Node 24 via `test/adapters.test.ts`; not tested elsewhere.
- **Framework coupling:** none.
- **Fallbacks:** the fetch entry needs none.
- **Limits:** a body that is not already parsed is not read. Date-form `Retry-After` needs a caller-supplied `now`.

Checked 2026-12-11 against src/fetch/index.ts.

Undici codes (`UND_ERR_CONNECT_TIMEOUT`, `UND_ERR_HEADERS_TIMEOUT`, `UND_ERR_BODY_TIMEOUT`, `UND_ERR_SOCKET`, `UND_ERR_CLOSED`, `UND_ERR_ABORTED`) were checked on 2026-12-12 against undici.nodejs.org/api/Errors. The docs advise reading `code`, not `instanceof`, and `fetch` wraps the code on `cause`, which the parser reads. The docs page does not give one complete list, so a code not listed here becomes `CORE.UNKNOWN` until it is mapped through `overrides`.
