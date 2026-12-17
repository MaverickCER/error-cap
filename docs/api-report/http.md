# http

## Interfaces

### HttpResponseDescriptor

A framework-neutral HTTP response: a status, headers and a public-only body. Pass the parts to your framework's response.

#### Properties

##### body

```ts
readonly body: SerializedError;
```

The public block, the retry advice and the correlation id. Send it as JSON.

##### headers

```ts
readonly headers: Readonly<Record<string, string>>;
```

Header names in lower case. Always holds `content-type`, `x-content-type-options: nosniff` and a sandboxing `content-security-policy`; may hold the correlation id and `retry-after`.

##### status

```ts
readonly status: number;
```

The HTTP status code, an integer from 100 to 599.

***

### HttpResponseOptions

Options for [toHttpResponse](#tohttpresponse). The `limits` and `redaction` options are the serializer's.

#### Extends

- `Pick`\<[`SerializeOptions`](index.md#serializeoptions), `"limits"` \| `"redaction"`\>

#### Properties

##### cacheControl?

```ts
readonly optional cacheControl?: string | false;
```

The `cache-control` header. A string replaces the default and `false` leaves the header out.

###### Default Value

```ts
"no-store"
```

##### correlationHeader?

```ts
readonly optional correlationHeader?: string;
```

Header that carries the correlation id when the error has one. The name is lower-cased.

###### Default Value

```ts
undefined, so no correlation header is sent.
```

##### definitions?

```ts
readonly optional definitions?: readonly DefinitionSource[];
```

The definitions whose `httpStatus` gives the status when `status` is left out. The core definitions are always known.

###### Default Value

```ts
undefined, so only the core definitions are known.
```

##### limits?

```ts
readonly optional limits?: Partial<ResourceLimits>;
```

Overrides for the work bounds. `maxSerializedBytes` caps the output size.

###### Default Value

The default limits, where `maxSerializedBytes` is 65536.

###### Inherited from

[`SerializeOptions`](index.md#serializeoptions).[`limits`](index.md#limits-5)

##### redaction?

```ts
readonly optional redaction?: RedactionPolicy;
```

The policy applied while rebuilding the error.

###### Default Value

```ts
The baseline policy, with no custom rules.
```

###### Inherited from

[`SerializeOptions`](index.md#serializeoptions).[`redaction`](index.md#redaction-3)

##### retryAfter?

```ts
readonly optional retryAfter?: boolean;
```

Send `Retry-After` (whole seconds, rounded up) when the error carries `retryAfterMs`.

###### Default Value

```ts
true
```

##### status?

```ts
readonly optional status?: number | ((error) => number);
```

The application's own policy: a number or a function of the error. A status that carries no body (1xx, 204, 205,
304) or is outside 100 to 599 throws `RangeError`.

###### Default Value

undefined, so the status is the `httpStatus` of the error's definition, or 500.

##### strictTransportSecurity?

```ts
readonly optional strictTransportSecurity?: string;
```

The `strict-transport-security` header, for an app that sets it on every response.

###### Default Value

```ts
undefined, so the header is left to the server or edge.
```

***

### ProblemDetails

An RFC 9457 problem details object (`application/problem+json`). Built from the client shape, so it never holds diagnostics.

#### Indexable

```ts
[extension: string]: unknown
```

Members the options added.

#### Properties

##### category

```ts
readonly category: string;
```

The error category, for example "validation".

##### code

```ts
readonly code: string;
```

The stable error code, for example "STRIPE.RATE_LIMITED".

##### detail

```ts
readonly detail: string;
```

The public message, localized when the options carry a resolver.

##### errors?

```ts
readonly optional errors?: readonly {
  code:   | "string"
     | "number"
     | "boolean"
     | "object"
     | "integer"
     | "date"
     | "invalid"
     | "required"
     | "taken"
     | "mismatch"
     | "array"
     | "literal"
     | "picklist"
     | "email"
     | "url"
     | "uuid"
     | "non_empty"
     | "min_length"
     | "max_length"
     | "length"
     | "min_value"
     | "max_value"
     | "gt_value"
     | "lt_value"
     | "value"
     | "regex"
     | "starts_with"
     | "ends_with"
     | "includes"
     | "check";
  message?: string;
  messageId?: string;
  path: readonly (string | number)[];
}[];
```

Per-field problems, such as validation issues. Absent when the error has none.

##### instance?

```ts
readonly optional instance?: string;
```

The URI of this occurrence. Absent unless the options set `instance`.

##### messageId?

```ts
readonly optional messageId?: string;
```

The message id for the client to translate. Absent when the server localized the text.

##### nextStep?

```ts
readonly optional nextStep?: {
  action: TroubleshootingAction;
  text?: string;
};
```

The next step for the reader. Absent when the error has none.

###### action

```ts
readonly action: TroubleshootingAction;
```

What the reader can do.

###### text?

```ts
readonly optional text?: string;
```

The help text, when the error has one.

##### parameters?

```ts
readonly optional parameters?: Readonly<Record<string, ParameterValue>>;
```

The declared parameters. Absent when the error has none.

##### retryable

```ts
readonly retryable: Retryability;
```

Whether trying again can help: true, false or "unknown".

##### retryAfterSeconds?

```ts
readonly optional retryAfterSeconds?: number;
```

Seconds to wait before trying again. Absent when the error gives no delay.

##### status

```ts
readonly status: number;
```

The HTTP status code.

##### title

```ts
readonly title: string;
```

Always present. With "about:blank", the HTTP status phrase (RFC 9457 4.2.1). With a `typeBase`, the definition's
`title` when `definitions` holds one, else the status phrase (RFC 9457 3.1.3: stable per type).

##### type

```ts
readonly type: string;
```

The problem type URI: the `typeBase` followed by the error code, or "about:blank" without a base.

***

### ProblemDetailsOptions

Options for [toProblemDetails](#toproblemdetails). The inherited options control message localization.

#### Extends

- [`ClientErrorOptions`](index.md#clienterroroptions)

#### Properties

##### acceptLanguage?

```ts
readonly optional acceptLanguage?: string;
```

An Accept-Language header; used when `locales` is not given.

###### Default Value

```ts
undefined
```

###### Inherited from

[`ClientErrorOptions`](index.md#clienterroroptions).[`acceptLanguage`](index.md#acceptlanguage)

##### definitions?

```ts
readonly optional definitions?: readonly DefinitionSource[];
```

The definitions that hold per-type titles (used only with a `typeBase`, so the title is stable for a type) and the
`httpStatus` that gives the status when `status` is left out.

###### Default Value

```ts
undefined, so the title is the status phrase and only the core definitions give a status.
```

##### extensions?

```ts
readonly optional extensions?: Readonly<Record<string, JsonValue>>;
```

Extra members of the problem body. A name the body already declares, or one that is unsafe (`__proto__`,
`constructor`, `prototype`), throws `TypeError`.

###### Default Value

```ts
No extensions.
```

##### instance?

```ts
readonly optional instance?: string;
```

The `instance` URI of this occurrence, such as a request path or id. Control characters and line breaks are
removed and the text is cut at 2048 characters; an empty result leaves `instance` out.

###### Default Value

undefined, so `instance` is left out.

##### keepMessageId?

```ts
readonly optional keepMessageId?: boolean;
```

Send the id even when the server localized the text.

###### Default Value

```ts
false
```

###### Inherited from

[`ClientErrorOptions`](index.md#clienterroroptions).[`keepMessageId`](index.md#keepmessageid)

##### locales?

```ts
readonly optional locales?: readonly string[];
```

Preferred locales, best first.

###### Default Value

undefined, so `acceptLanguage` is read, then the default locale applies.

###### Inherited from

[`ClientErrorOptions`](index.md#clienterroroptions).[`locales`](index.md#locales)

##### resolver?

```ts
readonly optional resolver?: MessageResolver;
```

The server's message map. With it the text is localized here and the message id is left out (the text replaces
it); without it the client gets the id to translate itself.

###### Default Value

undefined, so the client gets `messageId` and the default-language message.

###### Inherited from

[`ClientErrorOptions`](index.md#clienterroroptions).[`resolver`](index.md#resolver)

##### status?

```ts
readonly optional status?: number | ((error) => number);
```

The application's own policy: a number or a function of the error. A status that carries no body (1xx, 204, 205,
304) or is outside 100 to 599 throws `RangeError`.

###### Default Value

undefined, so the status is the `httpStatus` of the error's definition (from `definitions`), or 500.

##### titles?

```ts
readonly optional titles?: (status, error) => string | undefined;
```

Replaces the `title`. Return undefined to keep the default.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `status` | `number` |
| `error` | [`NormalizedError`](index.md#normalizederror) |

###### Returns

`string` \| `undefined`

###### Default Value

```ts
undefined, so the default title applies.
```

##### typeBase?

```ts
readonly optional typeBase?: string;
```

Prefix for the `type` URI, such as your errors page address ending in a slash. The error code is appended. Without it `type` is `about:blank`.

###### Default Value

undefined, so `type` is "about:blank".

##### values?

```ts
readonly optional values?: Readonly<Record<string, string | number | boolean>>;
```

Extra or overriding interpolation values.

###### Default Value

```ts
undefined, so only the error's own public parameters are used.
```

###### Inherited from

[`ClientErrorOptions`](index.md#clienterroroptions).[`values`](index.md#values)

***

### ProblemResponseDescriptor

An HTTP response carrying a problem, for any framework.

#### Properties

##### body

```ts
readonly body: ProblemDetails;
```

The problem itself. Send it as JSON.

##### headers

```ts
readonly headers: Readonly<Record<string, string>>;
```

`content-type`, and `content-language` and `retry-after` when known.

##### status

```ts
readonly status: number;
```

The status of the problem.

***

### ProblemResponseOptions

Options for [toProblemResponse](#toproblemresponse).

#### Properties

##### cacheControl?

```ts
readonly optional cacheControl?: string | false;
```

The `cache-control` header. A string replaces the default and `false` leaves the header out.

###### Default Value

```ts
"no-store"
```

##### locale?

```ts
readonly optional locale?: string;
```

The language of the text, sent as `content-language`.

###### Default Value

undefined, so there is no `content-language` header.

##### strictTransportSecurity?

```ts
readonly optional strictTransportSecurity?: string;
```

The `strict-transport-security` header, for an app that sets it on every response.

###### Default Value

```ts
undefined, so the header is left to the server or edge.
```

## Variables

### problemDetailsSchema

```ts
const problemDetailsSchema: Readonly<Record<string, JsonValue>>;
```

The OpenAPI 3.1 schema object of the problem body [toProblemDetails](#toproblemdetails) builds.

## Functions

### httpStatusFrom()

```ts
function httpStatusFrom(sources, fallback): (error) => number;
```

The status function for `toHttpResponse` and `toProblemDetails`: each definition's `httpStatus`, with error-cap's own
definitions always included. A code with no status, and a value that is not a built error, gives `fallback`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `sources` | readonly [`DefinitionSource`](index.md#definitionsource)[] | Definitions or catalogs that carry `httpStatus`. |
| `fallback` | `number` | The status for any other code, an integer from 100 to 599. |

#### Returns

A function from an error to a status.

(`error`) => `number`

#### Throws

RangeError when `fallback` is not an integer from 100 to 599.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { httpStatusFrom } from "@maverickcer/error-cap/http"

const status = httpStatusFrom([], 500)
```

***

### isProblemDetails()

```ts
function isProblemDetails(value): value is ProblemDetails;
```

Tells whether a value, such as a parsed response body, has the shape `toProblemDetails` builds.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `value` | `unknown` | Anything. |

#### Returns

`value is ProblemDetails`

True when the required members are present with the right types. Extra members are allowed.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs. It never throws.

#### Example

```ts
import { isProblemDetails } from "@maverickcer/error-cap/http"

isProblemDetails({ status: 404 }) // false
```

***

### toHttpResponse()

```ts
function toHttpResponse(given, settings?): HttpResponseDescriptor;
```

Builds a framework-neutral response description. The body holds only `schemaVersion`, `identity`, `category`,
`level`, `public`, `retry` and `context.correlationId`, with `groups` and `causes` empty: no other context member,
group, cause, aggregate child, truncation record or diagnostic. A value that is not a built error is sent as
`CORE.UNKNOWN`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `given` | [`NormalizedError`](index.md#normalizederror) | The built error to send. |
| `settings` | [`HttpResponseOptions`](#httpresponseoptions) | The status policy, an optional correlation header and the serializer's limits and redaction. |

#### Returns

[`HttpResponseDescriptor`](#httpresponsedescriptor)

A frozen descriptor with `status`, `headers` and `body`.

#### Throws

RangeError when a given status is not an integer from 100 to 599 or carries no body (1xx, 204, 205, 304).

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { normalizeError } from "@maverickcer/error-cap"
import { toHttpResponse } from "@maverickcer/error-cap/http"

const error = normalizeError(new Error("boom"))
const response = toHttpResponse(error)
console.log(response.status, response.headers["content-type"])
```

***

### toProblemDetails()

```ts
function toProblemDetails(error, settings?): ProblemDetails;
```

Builds RFC 9457 problem details for any HTTP framework. `title` is a stable phrase, `detail` is the public message
(localized when the options carry a resolver) and `nextStep` is what the reader can do. The object is built from the
client shape, so it never holds diagnostics. A value that is not a built error is published as `CORE.UNKNOWN`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `error` | [`NormalizedError`](index.md#normalizederror) | The built error to describe. |
| `settings` | [`ProblemDetailsOptions`](#problemdetailsoptions) | The status policy, the `typeBase` and `instance` URIs, extensions, titles and the message localization options. |

#### Returns

[`ProblemDetails`](#problemdetails)

A frozen problem details object. Send it with the content type `application/problem+json`.

#### Throws

RangeError when a given status is not an integer from 100 to 599 or carries no body (1xx, 204, 205, 304). TypeError for a reserved extension name.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { normalizeError } from "@maverickcer/error-cap"
import { toProblemDetails } from "@maverickcer/error-cap/http"

const error = normalizeError(new Error("boom"))
const problem = toProblemDetails(error, { instance: "/orders/42" })
console.log(problem.type, problem.status) // "about:blank" 500
```

***

### toProblemResponse()

```ts
function toProblemResponse(problem, settings?): ProblemResponseDescriptor;
```

Describes the HTTP response of a problem, with the content type `application/problem+json`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `problem` | [`ProblemDetails`](#problemdetails) | A problem from `toProblemDetails`. |
| `settings` | [`ProblemResponseOptions`](#problemresponseoptions) | `locale` is the language of the text, sent as `content-language`; `cacheControl` replaces `no-store`. |

#### Returns

[`ProblemResponseDescriptor`](#problemresponsedescriptor)

A frozen status, headers and body.

#### Throws

TypeError when `problem` is not a problem details object. RangeError when its status carries no body.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { normalizeError } from "@maverickcer/error-cap"
import { toProblemDetails, toProblemResponse } from "@maverickcer/error-cap/http"

const problem = toProblemDetails(normalizeError(new Error("boom")))
const { status, headers, body } = toProblemResponse(problem)
const response = new Response(JSON.stringify(body), { status, headers })
```

#### Default Value

options `{}`, so there is no `content-language` header.

## References

### fromProblemDetails

Re-exports [fromProblemDetails](index.md#fromproblemdetails)
