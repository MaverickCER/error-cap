# valibot

## Interfaces

### ValibotParserOptions

Options for [createValibotParser](#createvalibotparser).

#### Properties

##### id?

```ts
readonly optional id?: string;
```

The parser id, shown in diagnostics and used to find the parser in a registry.

###### Default Value

```ts
"valibot"
```

##### priority?

```ts
readonly optional priority?: number;
```

The parser order. Parsers with a higher number run first.

###### Default Value

```ts
60
```

## Variables

### valibotMessages

```ts
const valibotMessages: MessageCatalog;
```

The default English text for Valibot issues as a message catalog, one `validation.<type>` entry per issue type.
Spread it into your message map and add translations next to it.

## Functions

### createValibotParser()

```ts
function createValibotParser(options?): ErrorParser<ErrorDefinition<"VALIDATION", "INVALID_INPUT">>;
```

Recognizes Valibot issues (`kind`, `type`, `message`, optional `path`) without importing Valibot.
Each field gets its issue type as the problem code, so a client can show the text of `validation.<type>` in the
reader's language. Valibot's message and `received` texts, which can echo what the person typed, are kept only with
`diagnostics: "full"`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`ValibotParserOptions`](#valibotparseroptions) | The parser id and priority. |

#### Returns

[`ErrorParser`](index.md#errorparser)\<[`ErrorDefinition`](index.md#errordefinition)\<`"VALIDATION"`, `"INVALID_INPUT"`\>\>

A parser for the `VALIDATION.INVALID_INPUT` identity, to pass to `createNormalizer` in `parsers`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.
Every issue in the list must have Valibot's shape, or the parser does not match.

#### Example

```ts
import { createNormalizer } from "@maverickcer/error-cap"
import { createValibotParser } from "@maverickcer/error-cap/valibot"

const normalizer = createNormalizer({ parsers: [createValibotParser()] })
const issues = [{ kind: "validation", type: "min_value", message: "too low", requirement: 13, path: [{ key: "age" }] }]
console.log(normalizer.normalize({ issues }).identity.code) // "VALIDATION.INVALID_INPUT"
```

***

### isMessageId()

```ts
function isMessageId(value): value is string;
```

True for a string that is a valid i18n message id: printable text of 1 to 500 characters with no control characters or outer whitespace.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `value` | `unknown` |

#### Returns

`value is string`

***

### normalizeValibotIssues()

```ts
function normalizeValibotIssues(issues, options?): NormalizedError;
```

Normalizes Valibot issues, for example `result.issues` from `safeParse`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `issues` | readonly `unknown`[] | The Valibot issue list. |
| `options` | [`NormalizeOptions`](index.md#normalizeoptions) | Normalizer options. When `parsers` is not set, the Valibot parser is used. |

#### Returns

[`NormalizedError`](index.md#normalizederror)

The normalized error with the issues as public fields.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { normalizeValibotIssues } from "@maverickcer/error-cap/valibot"

const issues = [{ kind: "validation", type: "min_value", message: "too low", requirement: 13, path: [{ key: "age" }] }]
const error = normalizeValibotIssues(issues)
console.log(error.identity.code) // "VALIDATION.INVALID_INPUT"
```
