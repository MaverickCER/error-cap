# standard-schema

## Interfaces

### StandardSchemaParserOptions

Options for [createStandardSchemaParser](#createstandardschemaparser).

#### Properties

##### id?

```ts
readonly optional id?: string;
```

The parser id, shown in diagnostics and used to find the parser in a registry.

###### Default Value

```ts
"standard-schema"
```

##### priority?

```ts
readonly optional priority?: number;
```

The parser order. Parsers with a higher number run first.

###### Default Value

```ts
50
```

##### problemCode?

```ts
readonly optional problemCode?: (issue) => 
  | "string"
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
  | "check"
  | undefined;
```

Says what is wrong with a field, so the client can show a translated message by it. Receives the path and the
validator's message; return undefined for "invalid". The validator's text is never sent.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `issue` | \{ `message`: `string`; `path`: readonly (`string` \| `number`)[]; \} |
| `issue.message` | `string` |
| `issue.path` | readonly (`string` \| `number`)[] |

###### Returns

  \| `"string"`
  \| `"number"`
  \| `"boolean"`
  \| `"object"`
  \| `"integer"`
  \| `"date"`
  \| `"invalid"`
  \| `"required"`
  \| `"taken"`
  \| `"mismatch"`
  \| `"array"`
  \| `"literal"`
  \| `"picklist"`
  \| `"email"`
  \| `"url"`
  \| `"uuid"`
  \| `"non_empty"`
  \| `"min_length"`
  \| `"max_length"`
  \| `"length"`
  \| `"min_value"`
  \| `"max_value"`
  \| `"gt_value"`
  \| `"lt_value"`
  \| `"value"`
  \| `"regex"`
  \| `"starts_with"`
  \| `"ends_with"`
  \| `"includes"`
  \| `"check"`
  \| `undefined`

###### Default Value

```ts
undefined, so each field's code is "invalid".
```

## Variables

### VALIDATION\_INVALID\_INPUT

```ts
const VALIDATION_INVALID_INPUT: ErrorDefinition<"VALIDATION", "INVALID_INPUT">;
```

The one validation definition that the Standard Schema and Valibot parsers return. Per-field problems are public fields.

## Functions

### createStandardSchemaParser()

```ts
function createStandardSchemaParser(options?): ErrorParser<ErrorDefinition<"VALIDATION", "INVALID_INPUT">>;
```

Creates a parser for a Standard Schema V1 failure result (`{ issues }`). It never imports or calls a validator.
Use it for any validator that follows the Standard Schema spec. The validator's message text stays in diagnostics.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`StandardSchemaParserOptions`](#standardschemaparseroptions) | The parser id, the priority and an optional function that gives each issue a problem code. |

#### Returns

[`ErrorParser`](index.md#errorparser)\<[`ErrorDefinition`](index.md#errordefinition)\<`"VALIDATION"`, `"INVALID_INPUT"`\>\>

A parser for the `VALIDATION.INVALID_INPUT` identity, to pass to `createNormalizer` in `parsers`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.
Issues without a string `message` are skipped. A throwing `problemCode` is treated as returning undefined.

#### Example

```ts
import { createNormalizer } from "@maverickcer/error-cap"
import { createStandardSchemaParser } from "@maverickcer/error-cap/standard-schema"

const normalizer = createNormalizer({ parsers: [createStandardSchemaParser()] })
const error = normalizer.normalize({ issues: [{ message: "Required", path: ["email"] }] })
console.log(error.identity.code) // "VALIDATION.INVALID_INPUT"
```

***

### normalizeValidationIssues()

```ts
function normalizeValidationIssues(issues, options?): NormalizedError;
```

Normalizes a list of Standard Schema issues, for example `result.issues`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `issues` | readonly `unknown`[] | The issue list. Each issue needs a string `message` and may have a `path`. |
| `options` | [`NormalizeOptions`](index.md#normalizeoptions) | Normalizer options. When `parsers` is not set, the Standard Schema parser is used. |

#### Returns

[`NormalizedError`](index.md#normalizederror)

The normalized error with the issues as public fields.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { normalizeValidationIssues } from "@maverickcer/error-cap/standard-schema"

const error = normalizeValidationIssues([{ message: "Required", path: ["email"] }])
console.log(error.identity.code) // "VALIDATION.INVALID_INPUT"
```
