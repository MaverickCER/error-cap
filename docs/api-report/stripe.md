# stripe

## Interfaces

### StripeParserOptions

Options for [createStripeErrorParser](#createstripeerrorparser).

#### Properties

##### id?

```ts
readonly optional id?: string;
```

The parser id, shown in diagnostics and used to find the parser in a registry.

###### Default Value

```ts
"stripe"
```

##### overrides?

```ts
readonly optional overrides?: Readonly<Record<string, ErrorDefinition<string, string>>>;
```

Map a Stripe `decline_code`, `code` or `type:<raw type>` key to your own definition. The first matching key wins.

###### Default Value

```ts
No overrides, so the adapter's own definitions apply.
```

##### priority?

```ts
readonly optional priority?: number;
```

The parser order. Parsers with a higher number run first.

###### Default Value

```ts
100
```

## Type Aliases

### StripeDefinition

```ts
type StripeDefinition = 
  | typeof stripeErrors[keyof typeof stripeErrors]
  | typeof CORE_UNKNOWN;
```

The definitions the Stripe parser can return: the adapter's own, the core unknown error and any `overrides` you pass.

## Variables

### stripeErrors

```ts
const stripeErrors: Readonly<{
  API_ERROR: ErrorDefinition<"STRIPE", "API_ERROR">;
  AUTHENTICATION_FAILED: ErrorDefinition<"STRIPE", "AUTHENTICATION_FAILED">;
  CARD_CVC_INVALID: ErrorDefinition<"STRIPE", "CARD_CVC_INVALID">;
  CARD_DECLINED: ErrorDefinition<"STRIPE", "CARD_DECLINED">;
  CARD_ERROR: ErrorDefinition<"STRIPE", "CARD_ERROR">;
  CARD_EXPIRED: ErrorDefinition<"STRIPE", "CARD_EXPIRED">;
  CARD_NUMBER_INVALID: ErrorDefinition<"STRIPE", "CARD_NUMBER_INVALID">;
  CONNECTION_FAILED: ErrorDefinition<"STRIPE", "CONNECTION_FAILED">;
  IDEMPOTENCY_CONFLICT: ErrorDefinition<"STRIPE", "IDEMPOTENCY_CONFLICT">;
  INSUFFICIENT_FUNDS: ErrorDefinition<"STRIPE", "INSUFFICIENT_FUNDS">;
  INVALID_REQUEST: ErrorDefinition<"STRIPE", "INVALID_REQUEST">;
  PERMISSION_DENIED: ErrorDefinition<"STRIPE", "PERMISSION_DENIED">;
  PROCESSING_FAILED: ErrorDefinition<"STRIPE", "PROCESSING_FAILED">;
  RATE_LIMITED: ErrorDefinition<"STRIPE", "RATE_LIMITED">;
  RESOURCE_MISSING: ErrorDefinition<"STRIPE", "RESOURCE_MISSING">;
}>;
```

The error definitions the Stripe parser can return, one per kind of card, request or connection failure.
The adapter owns these identities. Map them to your own with the parser's `overrides` option.

## Functions

### createStripeErrorParser()

```ts
function createStripeErrorParser<O>(options?): ErrorParser<StripeDefinition | O[keyof O]>;
```

Creates a parser for structured Stripe errors, both SDK error objects and raw `{ error }` response bodies.
It reads the error type, code, decline code and `advice_code` (a retry hint). It never imports Stripe and never matches on message text.
A value needs a Stripe-only field beside the type (such as `requestId`, `statusCode`, `rawType`, `doc_url` or
`decline_code`), so an object that only names a type string is not mapped.
Use it so a declined card becomes a stable identity with a safe public message and a next step.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| `O` *extends* `Readonly`\<`Record`\<`string`, [`ErrorDefinition`](index.md#errordefinition)\<`string`, `string`\>\>\> | `Record`\<`never`, `never`\> |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`StripeParserOptions`](#stripeparseroptions) & \{ `overrides?`: `O`; \} | The parser id, the priority and your own definitions for specific Stripe codes. |

#### Returns

[`ErrorParser`](index.md#errorparser)\<[`StripeDefinition`](#stripedefinition) \| `O`\[keyof `O`\]\>

A parser to pass to `createNormalizer` in the `parsers` option.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.
Provider fields such as `requestId` and `paymentIntentId` go to diagnostics only, never to the public data.

#### Example

```ts
import { createNormalizer } from "@maverickcer/error-cap"
import { createStripeErrorParser } from "@maverickcer/error-cap/stripe"

const normalizer = createNormalizer({ parsers: [createStripeErrorParser()] })
const error = normalizer.normalize({
  error: { type: "card_error", code: "card_declined", decline_code: "insufficient_funds" },
})
console.log(error.identity.code) // "STRIPE.INSUFFICIENT_FUNDS"
```
