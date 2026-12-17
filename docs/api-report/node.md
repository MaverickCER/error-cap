# node

## Interfaces

### SourceSnippetOptions

Options for [attachSourceSnippet](#attachsourcesnippet).

#### Properties

##### read

```ts
readonly read: (file) => Promise<string | undefined>;
```

Returns the source text for a file path, for example the original source found through a source map, or
`undefined` for a file you will not show. A stack is text and can name any path, so this entry opens no file
itself: your reader decides which paths are source files.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `file` | `string` |

###### Returns

`Promise`\<`string` \| `undefined`\>

##### redaction?

```ts
readonly optional redaction?: RedactionPolicy;
```

The policy that redacts secrets from the snippet.

###### Default Value

```ts
DEFAULT_REDACTION
```

## Functions

### attachSourceSnippet()

```ts
function attachSourceSnippet(error, options): Promise<NormalizedError<string>>;
```

Adds the 100 characters before and after the exact character that triggered the error, taken from the file named in
the error's origin. The text comes from your `read` function, so this entry opens no file itself. A forged stack can name
any path, so your `read` decides which paths it serves. Never throws; a `read` that fails or finds nothing returns the error unchanged. Meant for
development and the dev panel: in production the file is usually a bundle.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `error` | [`NormalizedError`](index.md#normalizederror) | The normalized error whose origin names the file. |
| `options` | [`SourceSnippetOptions`](#sourcesnippetoptions) | Your `read` function and a redaction policy. |

#### Returns

`Promise`\<[`NormalizedError`](index.md#normalizederror)\<`string`\>\>

The error with a snippet in its origin, or the same error when there is no origin or no text.

#### Remarks

Runtimes: Node.js only.

#### Example

```ts
import { normalizeError } from "@maverickcer/error-cap"
import { attachSourceSnippet } from "@maverickcer/error-cap/node"

const read = async (file: string) => (file.endsWith(".ts") ? readFile(file, "utf8") : undefined)
const error = await attachSourceSnippet(normalizeError(new Error("boom")), { read })
console.log(error.diagnostics?.origin?.file)
```
