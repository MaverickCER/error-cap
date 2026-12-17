import { ownView } from "../built/index.js"
import { createDefinitionFactory } from "../definition-factory/index.js"
import { CORE_UNKNOWN, type ErrorDefinition } from "../definitions/index.js"
import type { ErrorParser, ParserContext, ParserResult } from "../parsers/index.js"

const PAY = {
  text: "Check your payment details, or use a different payment method.",
  action: "use-another-method",
} as const
const LATER = {
  text: "We are having trouble with our payment provider. Try again later.",
  action: "retry-later",
} as const
const def = createDefinitionFactory({
  namespace: "STRIPE",
  groups: ["stripe", "payments"],
  owner: "@maverickcer/error-cap/stripe",
  fallbackTroubleshooting: LATER,
  statuses: {
    CARD_DECLINED: 402,
    INSUFFICIENT_FUNDS: 402,
    CARD_EXPIRED: 402,
    CARD_CVC_INVALID: 402,
    CARD_NUMBER_INVALID: 402,
    PROCESSING_FAILED: 502,
    CARD_ERROR: 402,
    IDEMPOTENCY_CONFLICT: 409,
    RATE_LIMITED: 503,
    CONNECTION_FAILED: 502,
    API_ERROR: 502,
  },
  fixes: {
    CARD_DECLINED: "Nothing to fix in code: the issuer declined. Offer another payment method.",
    INSUFFICIENT_FUNDS:
      "Nothing to fix in code: the card has too little money. Offer another payment method.",
    CARD_EXPIRED: "Nothing to fix in code: ask for a card that has not expired.",
    CARD_CVC_INVALID:
      "Ask for the security code again; check the form passes it to Stripe unchanged.",
    CARD_NUMBER_INVALID:
      "Ask for the card number again; check the form passes it to Stripe unchanged.",
    PROCESSING_FAILED:
      "Retry later. When it keeps happening, check Stripe's status page and the request id in diagnostics.",
    CARD_ERROR:
      "Read diagnostics.originalCode for the decline code and add a mapping when it recurs.",
    INVALID_REQUEST:
      "Compare the request with Stripe's API reference. diagnostics.metadata names the parameter.",
    RESOURCE_MISSING: "Check that the id exists in this Stripe account and mode (test or live).",
    IDEMPOTENCY_CONFLICT:
      "Use a new idempotency key, or send exactly the request the key was first used with.",
    RATE_LIMITED: "Back off and retry, and lower the request rate.",
    AUTHENTICATION_FAILED: "Check the API key belongs to this mode and was not rolled or deleted.",
    PERMISSION_DENIED: "Give the restricted key the permission this call needs.",
    CONNECTION_FAILED: "Check network access to the Stripe API and retry.",
    API_ERROR: "Retry later. When it persists, contact Stripe support with the request id.",
  },
})

/**
 * The error definitions the Stripe parser can return, one per kind of card, request or connection failure.
 * The adapter owns these identities. Map them to your own with the parser's `overrides` option.
 */
export const stripeErrors = Object.freeze({
  /** The card issuer declined the payment and gave no more specific reason. */
  CARD_DECLINED: def(
    "CARD_DECLINED",
    "payment",
    "The payment could not be completed.",
    { retryable: false },
    PAY,
    "info",
  ),
  /** The card has insufficient funds. */
  INSUFFICIENT_FUNDS: def(
    "INSUFFICIENT_FUNDS",
    "payment",
    "The payment could not be completed.",
    { retryable: false },
    PAY,
    "info",
  ),
  /** The card has expired. */
  CARD_EXPIRED: def(
    "CARD_EXPIRED",
    "payment",
    "The payment method has expired.",
    { retryable: false },
    { text: "Your card has expired. Use a different card.", action: "use-another-method" },
    "info",
  ),
  /** The card security code is wrong or missing. */
  CARD_CVC_INVALID: def(
    "CARD_CVC_INVALID",
    "payment",
    "The payment details are not valid.",
    { retryable: false },
    { text: "Check the security code on your card and enter it again.", action: "fix-input" },
  ),
  /** The card number is wrong. */
  CARD_NUMBER_INVALID: def(
    "CARD_NUMBER_INVALID",
    "payment",
    "The payment details are not valid.",
    { retryable: false },
    { text: "Check the card number and enter it again.", action: "fix-input" },
  ),
  /** Stripe or the issuer failed while processing the card. */
  PROCESSING_FAILED: def(
    "PROCESSING_FAILED",
    "payment",
    "The payment could not be processed.",
    { retryable: "unknown" },
    {
      text: "The payment could not be processed. Try again in a few minutes.",
      action: "retry-later",
    },
    "error",
  ),
  /** A card error with no decline code or code that this adapter maps. */
  CARD_ERROR: def(
    "CARD_ERROR",
    "payment",
    "The payment could not be completed.",
    { retryable: "unknown" },
    PAY,
  ),
  /** Stripe rejected the request as malformed. The `param` name is published as a failing field. */
  INVALID_REQUEST: def(
    "INVALID_REQUEST",
    "validation",
    "The payment request was not valid.",
    { retryable: false },
    { text: "Check the information you entered and try again.", action: "fix-input" },
    "error",
  ),
  /** The payment resource does not exist. */
  RESOURCE_MISSING: def("RESOURCE_MISSING", "not-found", "The payment resource was not found.", {
    retryable: false,
  }),
  /** The idempotency key was reused with different parameters. */
  IDEMPOTENCY_CONFLICT: def(
    "IDEMPOTENCY_CONFLICT",
    "conflict",
    "This request conflicts with an earlier one.",
    { retryable: false },
    {
      text: "This payment was already submitted. Check your account before trying again.",
      action: "wait",
    },
  ),
  /** Stripe rate limited the request. Retry after backing off. */
  RATE_LIMITED: def(
    "RATE_LIMITED",
    "rate-limit",
    "Too many requests. Try again later.",
    { retryable: true, reason: "provider-backoff" },
    { text: "There have been too many attempts. Wait a minute, then try again.", action: "wait" },
  ),
  /** Stripe rejected the API credentials. */
  AUTHENTICATION_FAILED: def(
    "AUTHENTICATION_FAILED",
    "authentication",
    "The payment provider rejected the credentials.",
    { retryable: "unknown" },
    LATER,
    "fatal",
  ),
  /** The API key lacks permission for the request. */
  PERMISSION_DENIED: def(
    "PERMISSION_DENIED",
    "authorization",
    "The payment provider denied the request.",
    { retryable: "unknown" },
    LATER,
    "error",
  ),
  /** The connection to Stripe failed. */
  CONNECTION_FAILED: def(
    "CONNECTION_FAILED",
    "network",
    "The payment provider could not be reached.",
    { retryable: "unknown" },
    {
      text: "We are having trouble contacting the payment provider. Check your connection and try again later.",
      action: "check-connection",
    },
  ),
  /** Stripe had an internal problem. */
  API_ERROR: def("API_ERROR", "unavailable", "The payment provider had a problem."),
})

/** A table entry, never something inherited from `Object.prototype` such as `constructor`. */
const own = <V>(table: Readonly<Record<string, V>>, key: string): V | undefined =>
  Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined

type RawType =
  | "card_error"
  | "invalid_request_error"
  | "api_error"
  | "authentication_error"
  | "rate_limit_error"
  | "api_connection_error"
  | "permission_error"
  | "idempotency_error"

const SDK_TO_RAW: Readonly<Record<string, RawType>> = {
  StripeCardError: "card_error",
  StripeInvalidRequestError: "invalid_request_error",
  StripeAPIError: "api_error",
  StripeAuthenticationError: "authentication_error",
  StripeRateLimitError: "rate_limit_error",
  StripeConnectionError: "api_connection_error",
  StripePermissionError: "permission_error",
  StripeIdempotencyError: "idempotency_error",
}
// Both the SDK class name and the raw type name lead to the raw type.
const RAW_TYPE: ReadonlyMap<unknown, RawType> = new Map(
  Object.entries(SDK_TO_RAW).flatMap(([sdk, raw]): [string, RawType][] => [
    [sdk, raw],
    [raw, raw],
  ]),
)
const BY_DECLINE: ReadonlyMap<unknown, keyof typeof stripeErrors> = new Map<
  unknown,
  keyof typeof stripeErrors
>([
  ["insufficient_funds", "INSUFFICIENT_FUNDS"],
  ["expired_card", "CARD_EXPIRED"],
  ["incorrect_cvc", "CARD_CVC_INVALID"],
  ["invalid_cvc", "CARD_CVC_INVALID"],
  ["incorrect_number", "CARD_NUMBER_INVALID"],
  ["invalid_number", "CARD_NUMBER_INVALID"],
  ["processing_error", "PROCESSING_FAILED"],
  ["card_declined", "CARD_DECLINED"],
])
const BY_TYPE: Readonly<Record<RawType, keyof typeof stripeErrors>> = {
  card_error: "CARD_ERROR",
  invalid_request_error: "INVALID_REQUEST",
  idempotency_error: "IDEMPOTENCY_CONFLICT",
  rate_limit_error: "RATE_LIMITED",
  authentication_error: "AUTHENTICATION_FAILED",
  permission_error: "PERMISSION_DENIED",
  api_connection_error: "CONNECTION_FAILED",
  api_error: "API_ERROR",
}

/** A parameter name that is fit to publish. */
const SAFE_PARAM = /^[A-Za-z0-9_.[\]]{1,100}$/

/** Options for {@link createStripeErrorParser}. */
export interface StripeParserOptions {
  /**
   * The parser id, shown in diagnostics and used to find the parser in a registry.
   * @defaultValue "stripe"
   */
  readonly id?: string
  /**
   * The parser order. Parsers with a higher number run first.
   * @defaultValue 100
   */
  readonly priority?: number
  /**
   * Map a Stripe `decline_code`, `code` or `type:<raw type>` key to your own definition. The first matching key wins.
   * @defaultValue No overrides, so the adapter's own definitions apply.
   */
  readonly overrides?: Readonly<Record<string, ErrorDefinition>>
}

interface Evidence {
  readonly type: RawType
  readonly code?: string | undefined
  readonly declineCode?: string | undefined
  readonly param?: string | undefined
  readonly requestId?: string | undefined
  readonly statusCode?: number | undefined
  readonly docUrl?: string | undefined
  readonly paymentIntentId?: string | undefined
  readonly adviceCode?: string | undefined
  readonly networkDeclineCode?: string | undefined
}

// Stripe's advice for what to do next with a declined payment. Only these three are read.
const ADVICE: Readonly<Record<string, boolean>> = {
  try_again_later: true,
  do_not_try_again: false,
  confirm_card_data: false,
}
// A network decline code is a short code from the card network; anything else is not recorded.
const SAFE_CODE = /^[A-Za-z0-9_.-]{1,32}$/
const safeCode = (v: unknown): string | undefined =>
  typeof v === "string" && SAFE_CODE.test(v) ? v : undefined

const text = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined)

/**
 * Fields only a Stripe SDK error or a Stripe API error body carries. A value with the right `type` and none of
 * these is not trusted: any code can name a type string.
 */
const STRIPE_FIELDS = [
  "requestId",
  "request_id",
  "statusCode",
  "doc_url",
  "decline_code",
  "declineCode",
  "rawType",
  "raw",
  "headers",
  "param",
  "payment_intent",
  "charge",
  "request_log_url",
] as const
const hasStripeShape = (props: ReadonlyMap<string, unknown>): boolean =>
  STRIPE_FIELDS.some((name) => props.get(name) !== undefined && props.get(name) !== null)

function extract(input: unknown, ctx: ParserContext): Evidence | undefined {
  if (typeof input !== "object" || !input) return undefined
  let props = ctx.inspect(input)
  const wrapped = props.get("error")
  if (props.size === 1 && typeof wrapped === "object" && wrapped) props = ctx.inspect(wrapped)
  const raw = RAW_TYPE.get(text(props.get("rawType")) ?? text(props.get("type")))
  if (raw === undefined || !hasStripeShape(props)) return undefined
  const intent = props.get("payment_intent")
  const intentId =
    typeof intent === "string"
      ? intent
      : typeof intent === "object" && intent
        ? text(ctx.inspect(intent).get("id"))
        : undefined
  const status = props.get("statusCode") ?? props.get("status")
  return {
    type: raw,
    code: text(props.get("code")),
    declineCode: text(props.get("decline_code")) ?? text(props.get("declineCode")),
    param: text(props.get("param")),
    requestId: text(props.get("requestId")) ?? text(props.get("request_id")),
    // Only a number can be finite.
    statusCode: Number.isFinite(status) ? (status as number) : undefined,
    docUrl: text(props.get("doc_url")),
    paymentIntentId: intentId,
    adviceCode: safeCode(props.get("advice_code")),
    networkDeclineCode: safeCode(props.get("network_decline_code")),
  }
}

function pick(e: Evidence, overrides: StripeParserOptions["overrides"]): ErrorDefinition {
  for (const key of [e.declineCode, e.code, `type:${e.type}`]) {
    const hit = key === undefined || overrides === undefined ? undefined : own(overrides, key)
    if (hit !== undefined) return hit
  }
  if (e.type === "card_error") {
    for (const key of [e.declineCode, e.code]) {
      const name = BY_DECLINE.get(key)
      if (name !== undefined) return stripeErrors[name]
    }
  }
  if (e.code === "resource_missing") return stripeErrors.RESOURCE_MISSING
  if (e.code === "rate_limit" || e.statusCode === 429) return stripeErrors.RATE_LIMITED
  if (e.statusCode === 401) return stripeErrors.AUTHENTICATION_FAILED
  return stripeErrors[BY_TYPE[e.type]]
}

/** The definitions the Stripe parser can return: the adapter's own, the core unknown error and any `overrides` you pass. */
export type StripeDefinition =
  (typeof stripeErrors)[keyof typeof stripeErrors] | typeof CORE_UNKNOWN

/**
 * Creates a parser for structured Stripe errors, both SDK error objects and raw `{ error }` response bodies.
 * It reads the error type, code, decline code and `advice_code` (a retry hint). It never imports Stripe and never matches on message text.
 * A value needs a Stripe-only field beside the type (such as `requestId`, `statusCode`, `rawType`, `doc_url` or
 * `decline_code`), so an object that only names a type string is not mapped.
 * Use it so a declined card becomes a stable identity with a safe public message and a next step.
 *
 * @param options - The parser id, the priority and your own definitions for specific Stripe codes.
 * @returns A parser to pass to `createNormalizer` in the `parsers` option.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * Provider fields such as `requestId` and `paymentIntentId` go to diagnostics only, never to the public data.
 * @example
 * ```ts
 * import { createNormalizer } from "@maverickcer/error-cap"
 * import { createStripeErrorParser } from "@maverickcer/error-cap/stripe"
 *
 * const normalizer = createNormalizer({ parsers: [createStripeErrorParser()] })
 * const error = normalizer.normalize({
 *   error: { type: "card_error", code: "card_declined", decline_code: "insufficient_funds" },
 * })
 * console.log(error.identity.code) // "STRIPE.INSUFFICIENT_FUNDS"
 * ```
 */
export function createStripeErrorParser<
  O extends Readonly<Record<string, ErrorDefinition>> = Record<never, never>,
>(
  options: StripeParserOptions & { readonly overrides?: O } = {},
): ErrorParser<StripeDefinition | O[keyof O]> {
  options = ownView(options)
  return {
    produces: [
      ...Object.values(stripeErrors),
      CORE_UNKNOWN,
      ...Object.values(options.overrides ?? {}),
    ] as readonly (StripeDefinition | O[keyof O])[],
    id: options.id ?? "stripe",
    priority: options.priority ?? 100,
    contract: 1,
    match: (input, ctx) => extract(input, ctx) !== undefined,
    parse: (input, ctx): ParserResult | undefined => {
      const e = extract(input, ctx)
      if (e === undefined) return undefined
      const definition = pick(e, options.overrides)
      const metadata: Record<string, string | number> = { stripeType: e.type }
      if (e.declineCode !== undefined) metadata["declineCode"] = e.declineCode
      if (e.param !== undefined) metadata["param"] = e.param
      if (e.requestId !== undefined) metadata["requestId"] = e.requestId
      if (e.statusCode !== undefined) metadata["statusCode"] = e.statusCode
      if (e.docUrl !== undefined) metadata["docUrl"] = e.docUrl
      if (e.paymentIntentId !== undefined) metadata["paymentIntentId"] = e.paymentIntentId
      if (e.adviceCode !== undefined) metadata["adviceCode"] = e.adviceCode
      if (e.networkDeclineCode !== undefined) metadata["networkDeclineCode"] = e.networkDeclineCode
      // No advice is named "undefined", so no code finds nothing.
      const advice = own(ADVICE, String(e.adviceCode))
      const diagnostics = { provider: "stripe", originalCode: e.code ?? e.type, metadata }
      return {
        definition,
        diagnostics,
        ...(advice === undefined
          ? {}
          : { retry: { retryable: advice, reason: `provider-advice.${e.adviceCode}` } }),
        ...(e.type === "invalid_request_error" && e.param && SAFE_PARAM.test(e.param)
          ? {
              fields: [{ path: e.param.split(/[.[\]]/).filter(Boolean), code: "invalid" as const }],
            }
          : {}),
      }
    },
  }
}
