# docs

## Interfaces

### CommentUpdate

What `updateComment` returns: the new comment text and which tags it added, annotated or found stale.

#### Properties

##### added

```ts
readonly added: string[];
```

Codes whose `@error` line was added.

##### annotated

```ts
readonly annotated: string[];
```

Codes whose existing `@error` line got a new annotation.

##### stale

```ts
readonly stale: string[];
```

Codes with an `@error` line that no longer appears in the function's types.

##### text

```ts
readonly text: string;
```

The comment after the edit. Equal to the input when nothing changed.

***

### DocsFinding

One error code found on one function, reported as unregistered or stale.

#### Properties

##### code

```ts
readonly code: string;
```

The error code, for example "STRIPE.RATE_LIMITED".

##### file

```ts
readonly file: string;
```

The absolute path of the source file.

##### name

```ts
readonly name: string;
```

The name of the exported function or variable.

***

### DocsOptions

Options for [syncDocs](#syncdocs).

#### Properties

##### definitions

```ts
readonly definitions: readonly DefinitionSource[];
```

The definitions or catalogs that declare every error code the project can return.

##### include?

```ts
readonly optional include?: (file) => boolean;
```

Only files whose absolute path passes this test.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `file` | `string` |

###### Returns

`boolean`

###### Default Value

Every source file that is not a story, a test or inside a `test` folder of the project.

##### mode

```ts
readonly mode: "check" | "write";
```

`check` reports and changes nothing; `write` updates the doc comments.

##### project

```ts
readonly project: string;
```

Path to the project's tsconfig.json.

##### prune?

```ts
readonly optional prune?: boolean;
```

With `write`, also remove `@error` lines whose code the function can no longer return.

###### Default Value

```ts
false
```

***

### DocsResult

What [syncDocs](#syncdocs) found, and what it wrote in `write` mode.

#### Properties

##### drift

```ts
readonly drift: readonly {
  added: readonly string[];
  annotated: readonly string[];
  file: string;
  name: string;
}[];
```

Files whose comments differ from what the definitions say.

##### files

```ts
readonly files: number;
```

How many source files were scanned.

##### functions

```ts
readonly functions: number;
```

How many exported functions were checked.

##### ok

```ts
readonly ok: boolean;
```

True when nothing is unregistered or drifted, and no stale tag is left in the files.

##### stale

```ts
readonly stale: readonly DocsFinding[];
```

`@error` lines naming a code the function cannot return by type. Reported; removed only with `prune`.

##### undocumented

```ts
readonly undocumented: readonly {
  file: string;
  name: string;
}[];
```

Functions with no doc comment, so there is nothing to update.

##### unregistered

```ts
readonly unregistered: readonly DocsFinding[];
```

Codes a function can return that no definition declares. They block `--check`.

##### written

```ts
readonly written: readonly string[];
```

The files that were rewritten. Empty in `check` mode.

## Functions

### syncDocs()

```ts
function syncDocs(options): DocsResult;
```

Reads each exported function's typed error codes and keeps its `@error` doc lines in step with the definitions.
Use it in a check step so docs cannot drift from the code, and in write mode to fix them.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`DocsOptions`](#docsoptions) | The tsconfig path, the definitions, the mode and the optional prune and include settings. |

#### Returns

[`DocsResult`](#docsresult)

A frozen result with counts, the findings and the files written.

#### Throws

Error when the tsconfig cannot be read or has errors, or when a file to rewrite is not UTF-8.

#### Remarks

Runtimes: Node.js only.
It loads the TypeScript compiler from the project being scanned, so the project must have `typescript` installed.

#### Example

```ts
import { syncDocs } from "@maverickcer/error-cap/docs"
import { stripeErrors } from "@maverickcer/error-cap/stripe"

const result = syncDocs({
  project: "tsconfig.json",
  definitions: [stripeErrors],
  mode: "check",
})
if (!result.ok) console.log(result.drift)
```

***

### updateComment()

```ts
function updateComment(
   comment, 
   codes, 
   find, 
   prune
): CommentUpdate;
```

Rewrites one JSDoc block: marks each known `@error` line and adds missing ones. Pure string work.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `comment` | `string` | The full comment text, from the opening marker to the closing marker. |
| `codes` | readonly `string`[] | The error codes the function can return. |
| `find` | (`code`) => \| [`ErrorDefinition`](index.md#errordefinition)\<`string`, `string`\> \| `undefined` | Looks up a definition by code, or returns undefined for an unknown code. |
| `prune` | `boolean` | Remove `@error` lines whose code is not in `codes`. |

#### Returns

[`CommentUpdate`](#commentupdate)

The new comment text, the codes added, the codes annotated and the stale codes.
The text is the input when no tag changed or when the input is not a doc comment.

#### Remarks

Runtimes: Node.js only.

#### Example

```ts
import { updateComment } from "@maverickcer/error-cap/docs"

const result = updateComment("/** Saves it. */", [], () => undefined, false)
console.log(result.added) // []
```
