# fetch

## Interfaces

### HttpNormalizeOptions

Options for [normalizeHttpResponse](#normalizehttpresponse). They extend the normalizer options, which are used when no `normalizer` is given.

#### Extends

- [`NormalizeOptions`](index.md#normalizeoptions)

#### Properties

##### context?

```ts
readonly optional context?: ErrorContext;
```

Trusted, explicitly supplied context for the root error. Nothing is generated.

###### Default Value

```ts
No context.
```

###### Inherited from

[`NormalizeOptions`](index.md#normalizeoptions).[`context`](index.md#context-4)

##### definitions?

```ts
readonly optional definitions?: readonly DefinitionSource[];
```

Definitions to register besides the built-in `CORE` ones: single definitions or catalogs.

###### Default Value

Only the `CORE` definitions.

###### Inherited from

[`NormalizeOptions`](index.md#normalizeoptions).[`definitions`](index.md#definitions-2)

##### diagnostics?

```ts
readonly optional diagnostics?: DiagnosticsMode;
```

How much the diagnostics block holds.
"authored": only text your definitions and calls wrote, plus the thrown type, the code (only when it matches
`^[A-Za-z0-9_.:-]{1,64}$`), stack frame lines and the origin; no thrown message.
"full": the thrown message and values too, redacted on a best-effort basis.
"off": no diagnostics block.

###### Default Value

```ts
"authored"
```

###### Inherited from

[`NormalizeOptions`](index.md#normalizeoptions).[`diagnostics`](index.md#diagnostics-2)

##### groups?

```ts
readonly optional groups?: readonly string[] | ((definition) => readonly string[]);
```

Extra dashboard groups for every error this normalizer makes, or a function of the definition. Format `package` or `package:feature`.

###### Default Value

```ts
No extra groups.
```

###### Inherited from

[`NormalizeOptions`](index.md#normalizeoptions).[`groups`](index.md#groups-4)

##### hooks?

```ts
readonly optional hooks?: NormalizeHooks;
```

Callbacks for observing normalization. They cannot change the result.

###### Default Value

```ts
No hooks.
```

###### Inherited from

[`NormalizeOptions`](index.md#normalizeoptions).[`hooks`](index.md#hooks)

##### includeStack?

```ts
readonly optional includeStack?: boolean;
```

Keep stack traces in diagnostics. Diagnostics never reach public serialization. With "authored" the stack holds
frame lines only, never a message line.

###### Default Value

```ts
true
```

###### Inherited from

[`NormalizeOptions`](index.md#normalizeoptions).[`includeStack`](index.md#includestack)

##### limits?

```ts
readonly optional limits?: Partial<ResourceLimits>;
```

Overrides for the resource limits. Each value must be a positive safe integer.

###### Default Value

```ts
The package default limits.
```

###### Inherited from

[`NormalizeOptions`](index.md#normalizeoptions).[`limits`](index.md#limits-2)

##### normalizer?

```ts
readonly optional normalizer?: Normalizer;
```

A normalizer to reuse. When set, the inherited normalizer options are ignored.

###### Default Value

```ts
undefined, so a normalizer is created from the inherited options.
```

##### now?

```ts
readonly optional now?: () => number;
```

A clock that returns epoch milliseconds, needed only to read a date-form Retry-After.

###### Returns

`number`

###### Default Value

```ts
undefined, so a date-form Retry-After is ignored and only whole seconds are read.
```

##### parser?

```ts
readonly optional parser?: string;
```

Use only the parser with this id. A call can override it. Throws `TypeError` at normalize time when no parser has this id.

###### Default Value

```ts
All registered parsers run in priority order.
```

###### Inherited from

[`NormalizeOptions`](index.md#normalizeoptions).[`parser`](index.md#parser)

##### parsers?

```ts
readonly optional parsers?: 
  | ParserRegistry
  | readonly ErrorParser<ErrorDefinition<string, string>>[];
```

The parsers to run, as a shared registry or a list.

###### Default Value

```ts
No parsers; built-in recognition and the unknown fallback still apply.
```

###### Inherited from

[`NormalizeOptions`](index.md#normalizeoptions).[`parsers`](index.md#parsers)

##### redaction?

```ts
readonly optional redaction?: RedactionPolicy;
```

Extra redaction on top of the mandatory baseline.

###### Default Value

```ts
The default redaction policy.
```

###### Inherited from

[`NormalizeOptions`](index.md#normalizeoptions).[`redaction`](index.md#redaction-2)

***

### HttpResponseInput

An HTTP response that carries an error, in the minimal shape [normalizeHttpResponse](#normalizehttpresponse) reads.

#### Properties

##### body?

```ts
readonly optional body?: unknown;
```

The already parsed body, for example a provider error payload.

###### Default Value

```ts
undefined, so an empty object is normalized.
```

##### headers?

```ts
readonly optional headers?: 
  | Readonly<Record<string, string>>
  | {
  get: string | null | undefined;
};
```

A plain record or anything with `get(name)`. Only `retry-after` is read.

###### Union Members

`Readonly`\<`Record`\<`string`, `string`\>\>

***

###### Type Literal

```ts
{
  get: string | null | undefined;
}
```

###### get()

```ts
get(name): string | null | undefined;
```

Returns the header value for a name, or null or undefined when it is absent.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `name` | `string` |

###### Returns

`string` \| `null` \| `undefined`

###### Default Value

```ts
undefined, so no retry delay is read.
```

##### status

```ts
readonly status: number;
```

The HTTP status code. It must be an integer from 100 to 599.

##### statusText?

```ts
readonly optional statusText?: string;
```

The status text. Only the first 100 characters are kept, in diagnostics.

###### Default Value

```ts
undefined, so no status text is recorded.
```

## Type Aliases

### FetchDefinition

```ts
type FetchDefinition = 
  | typeof networkErrors[keyof typeof networkErrors]
  | typeof CORE_TIMEOUT
  | typeof CORE_CANCELLED;
```

The definitions the fetch parser can return: the network definitions, the core timeout and the core cancellation.

## Variables

### networkErrors

```ts
const networkErrors: Readonly<{
  CONNECTION_REFUSED: ErrorDefinition<"NETWORK", "CONNECTION_REFUSED">;
  CONNECTION_RESET: ErrorDefinition<"NETWORK", "CONNECTION_RESET">;
  DNS_FAILED: ErrorDefinition<"NETWORK", "DNS_FAILED">;
  INVALID_URL: ErrorDefinition<"NETWORK", "INVALID_URL">;
}>;
```

The network definitions the fetch parser can return: connection refused, connection reset, DNS failure and an
invalid address.
Timeouts and cancellations use the core definitions instead.

## Functions

### createFetchErrorParser()

```ts
function createFetchErrorParser(options?): ErrorParser<FetchDefinition>;
```

Creates a parser for network failures. It reads system and undici error codes on the error or on its direct
`cause`, and never reads the message. Use it for errors thrown by `fetch` or by Node's network layer.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | \{ `id?`: `string`; `priority?`: `number`; \} | The parser id (default "fetch.network") and the priority (default 90, higher runs first). |
| `options.id?` | `string` | - |
| `options.priority?` | `number` | - |

#### Returns

[`ErrorParser`](index.md#errorparser)\<[`FetchDefinition`](#fetchdefinition)\>

A parser to pass to `createNormalizer` in the `parsers` option.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.
Codes such as ETIMEDOUT map to the core timeout and UND_ERR_ABORTED maps to the core cancellation.

#### Example

```ts
import { createNormalizer } from "@maverickcer/error-cap"
import { createFetchErrorParser } from "@maverickcer/error-cap/fetch"

const normalizer = createNormalizer({ parsers: [createFetchErrorParser()] })
const failure = Object.assign(new Error("fetch failed"), { cause: { code: "ECONNREFUSED" } })
console.log(normalizer.normalize(failure).identity.code) // "NETWORK.CONNECTION_REFUSED"
```

***

### normalizeHttpResponse()

```ts
function normalizeHttpResponse(given, settings?): NormalizedError;
```

Normalizes an HTTP response that carries an error. The status is kept as diagnostic metadata only; it never sets
the category or retryability. The body goes through the normalizer so provider parsers apply.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `given` | [`HttpResponseInput`](#httpresponseinput) | The status, optional status text and headers, and the parsed body. |
| `settings` | [`HttpNormalizeOptions`](#httpnormalizeoptions) | A normalizer to reuse or normalizer options, plus a clock for date-form Retry-After. |

#### Returns

[`NormalizedError`](index.md#normalizederror)

The normalized error, with the status in diagnostics and `retryAfterMs` set from the Retry-After header,
never more than 24 hours (86,400,000 ms) because the server controls the value.
A status that is not an integer from 100 to 599 is left out of the diagnostics; the error is still built.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.
A Retry-After from the body's parser is kept; the header fills it only when the parser left it empty.

#### Example

```ts
import { normalizeHttpResponse } from "@maverickcer/error-cap/fetch"
import { createStripeErrorParser } from "@maverickcer/error-cap/stripe"

const error = normalizeHttpResponse(
  { status: 429, headers: { "retry-after": "7" }, body: { error: { type: "rate_limit_error", doc_url: "<stripe docs url>" } } },
  { parsers: [createStripeErrorParser()] },
)
console.log(error.retry.retryAfterMs) // 7000
```
