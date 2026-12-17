# conformance

## Interfaces

### ConformanceCase

One check of one contract rule. `run` throws when the rule is broken and returns nothing when it holds, so a case
runs under any test framework, or through `runCases`.

#### Type Parameters

| Type Parameter |
| ------ |
| `S` |

#### Properties

##### id

```ts
readonly id: string;
```

Stable across releases and unique in its list.

##### title

```ts
readonly title: string;
```

The guarantee, as one sentence.

#### Methods

##### run()

```ts
run(subject): void | Promise<void>;
```

Runs the check on a subject. Throws, or rejects, when the guarantee does not hold.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `subject` | `S` |

###### Returns

`void` \| `Promise`\<`void`\>

***

### ConformanceFailure

A case that failed.

#### Properties

##### check

```ts
readonly check: string;
```

The case id.

##### message

```ts
readonly message: string;
```

What the implementation did.

***

### ConformanceReport

The result of running a list of cases. Assert that `failures` is empty.

#### Properties

##### failures

```ts
readonly failures: readonly ConformanceFailure[];
```

Every failed case.

##### passed

```ts
readonly passed: boolean;
```

True when every case passed.

***

### DatabaseDriverSubject

A database driver and errors it is meant to classify.

#### Properties

##### accepts

```ts
readonly accepts: readonly Readonly<Record<string, unknown>>[];
```

Errors the driver accepts, each with its own `code` string.

##### driver

```ts
readonly driver: DatabaseErrorDriver;
```

The driver to check.

***

### ErrorParserSubject

A parser and at least one thrown value it is meant to recognize.

#### Properties

##### accepts

```ts
readonly accepts: readonly unknown[];
```

Thrown values the parser accepts.

##### parser

```ts
readonly parser: ErrorParser;
```

The parser to check.

***

### RedactionCorpus

The shape of `@maverickcer/error-cap/redaction-corpus.json`.

#### Properties

##### mustHide

```ts
readonly mustHide: readonly RedactionCorpusCase[];
```

Inputs from which every `hidden` string must be gone.

##### mustKeep

```ts
readonly mustKeep: readonly RedactionCorpusCase[];
```

Inputs that must come out unchanged.

***

### RedactionCorpusCase

One input of `redaction-corpus.json`.

#### Properties

##### hidden?

```ts
readonly optional hidden?: readonly CorpusText[];
```

Strings that must not be left after redaction.

##### id

```ts
readonly id: string;
```

Stable across releases and unique in the corpus.

##### rule

```ts
readonly rule: string;
```

The family of rules: "json", "url", "name", "shape", "value" or "view".

##### text

```ts
readonly text: CorpusText;
```

The input.

##### values?

```ts
readonly optional values?: readonly string[];
```

The app's own secrets, for the policy's `values`.

## Type Aliases

### CorpusText

```ts
type CorpusText = string | readonly string[];
```

A text of the corpus, written whole or in pieces so that no scanner reads the file as holding a secret.

***

### RedactionSubject

```ts
type RedactionSubject = (text, values) => string;
```

The redaction under test: the text with its secrets replaced, given the app's own secrets.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `text` | `string` |
| `values` | readonly `string`[] |

#### Returns

`string`

## Variables

### DATABASE\_DRIVER\_CASES

```ts
const DATABASE_DRIVER_CASES: readonly ConformanceCase<DatabaseDriverSubject>[];
```

The rules of the [DatabaseErrorDriver](database.md#databaseerrordriver) contract.

***

### ERROR\_PARSER\_CASES

```ts
const ERROR_PARSER_CASES: readonly ConformanceCase<ErrorParserSubject>[];
```

The rules of the [ErrorParser](index.md#errorparser) contract.

***

### ERROR\_STORE\_CASES

```ts
const ERROR_STORE_CASES: readonly ConformanceCase<ErrorStore>[];
```

The rules of the [ErrorStore](index.md#errorstore) contract. Each case needs a new, empty store.

***

### MESSAGE\_RESOLVER\_CASES

```ts
const MESSAGE_RESOLVER_CASES: readonly ConformanceCase<MessageResolver>[];
```

The rules of the [MessageResolver](index.md#messageresolver) contract.

***

### SOURCE\_READER\_CASES

```ts
const SOURCE_READER_CASES: readonly ConformanceCase<SourceSnippetOptions["read"]>[];
```

The rules of the `read` function given to `attachSourceSnippet`.

## Functions

### redactionCases()

```ts
function redactionCases(corpus, rules?): readonly ConformanceCase<RedactionSubject>[];
```

The corpus as conformance cases, one for each input. Pick the families your redaction covers with `rules`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `corpus` | [`RedactionCorpus`](#redactioncorpus) | The parsed `redaction-corpus.json`. |
| `rules?` | readonly `string`[] | The families to check. All of them when left out. |

#### Returns

readonly [`ConformanceCase`](#conformancecase)\<[`RedactionSubject`](#redactionsubject)\>[]

The frozen case list, for `runCases`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { redactionCases, runCases, type RedactionCorpus } from "@maverickcer/error-cap/conformance"

declare const corpus: RedactionCorpus
declare const redact: (text: string, values: readonly string[]) => string
const report = await runCases(redactionCases(corpus, ["url", "name", "value"]), () => redact)
console.log(report.failures)
```

#### Default Value

```ts
rules Every family in the corpus.
```

***

### runCases()

```ts
function runCases<S>(cases, create): Promise<ConformanceReport>;
```

Runs each case on a fresh subject.

#### Type Parameters

| Type Parameter |
| ------ |
| `S` |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `cases` | readonly [`ConformanceCase`](#conformancecase)\<`S`\>[] | A case list from this entry. |
| `create` | () => `S` | Makes the subject for one case. |

#### Returns

`Promise`\<[`ConformanceReport`](#conformancereport)\>

The failed cases.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs. Never throws for a broken subject.

#### Example

```ts
import { ERROR_STORE_CASES, runCases } from "@maverickcer/error-cap/conformance"
import { createErrorStore } from "@maverickcer/error-cap"

const report = await runCases(ERROR_STORE_CASES, () => createErrorStore())
console.log(report.passed)
```
