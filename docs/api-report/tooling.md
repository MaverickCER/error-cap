# tooling

## Interfaces

### ToolingMessages

The words the tooling functions say to a person. Replace any of them to translate or reword.

#### Properties

##### reportNeedsFlags

```ts
readonly reportNeedsFlags: string;
```

Said when the report command is missing a flag or has both modes.

###### Default Value

```ts
"error-cap report needs --definitions <module>, --out <dir> and exactly one of --check or --write."
```

## Type Aliases

### ReportArguments

```ts
type ReportArguments = 
  | {
  baseUrl?: string;
  definitions: string;
  mode: "check" | "write";
  name: string;
  ok: true;
  out: string;
}
  | {
  message: string;
  ok: false;
};
```

The flags of `error-cap report`, read from a command line.

#### Union Members

##### Type Literal

```ts
{
  baseUrl?: string;
  definitions: string;
  mode: "check" | "write";
  name: string;
  ok: true;
  out: string;
}
```

###### baseUrl?

```ts
readonly optional baseUrl?: string;
```

The address the pages are published to, when given.

###### definitions

```ts
readonly definitions: string;
```

The definitions module to import.

###### mode

```ts
readonly mode: "check" | "write";
```

Write the files, or only check them.

###### name

```ts
readonly name: string;
```

The package name, `package` when not given.

###### ok

```ts
readonly ok: true;
```

True when the flags are usable.

###### out

```ts
readonly out: string;
```

The folder the pages are written to or checked in.

***

##### Type Literal

```ts
{
  message: string;
  ok: false;
}
```

###### message

```ts
readonly message: string;
```

Why the words could not be used.

###### ok

```ts
readonly ok: false;
```

False when a flag is missing or both modes are given.

## Variables

### defaultToolingMessages

```ts
const defaultToolingMessages: ToolingMessages;
```

The English words, used when a message is not replaced.

## Functions

### compareReportPlan()

```ts
function compareReportPlan(plan, read): readonly string[];
```

The planned files that differ from what is there now.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `plan` | \{ `files`: readonly [`PlannedFile`](index.md#plannedfile)[]; \} | The planned files. |
| `plan.files` | readonly [`PlannedFile`](index.md#plannedfile)[] | - |
| `read` | (`path`) => `string` \| `undefined` | Returns the current text of a planned path, or undefined when the file is not there. A throw counts as missing. |

#### Returns

readonly `string`[]

The paths that are missing or different, in plan order. Empty means nothing drifted.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
const drifted = compareReportPlan(plan, (path) => files.get(path))
```

***

### parseReportArguments()

```ts
function parseReportArguments(args, messages?): ReportArguments;
```

Reads the words of `error-cap report`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `args` | readonly `string`[] | The command line words, starting with `report`. |
| `messages` | `Partial`\<[`ToolingMessages`](#toolingmessages)\> | Replacements for the words said to a person. |

#### Returns

[`ReportArguments`](#reportarguments)

The options, or `{ ok: false, message }` when a flag is missing or both `--check` and `--write` are given.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { parseReportArguments } from "@maverickcer/error-cap/tooling"

const parsed = parseReportArguments(["report", "--definitions", "d.mjs", "--out", "pages", "--check"])
```

***

### unsafeReportPaths()

```ts
function unsafeReportPaths(plan): readonly string[];
```

The planned paths that would leave the output folder when joined to it. Check before any write.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `plan` | \{ `files`: readonly [`PlannedFile`](index.md#plannedfile)[]; \} | The planned files. |
| `plan.files` | readonly [`PlannedFile`](index.md#plannedfile)[] | - |

#### Returns

readonly `string`[]

Every path that is empty, absolute, drive-lettered, backslashed, NUL-bearing or has an empty, `.` or `..`
  segment. Empty means every path is safe.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
if (unsafeReportPaths(plan).length > 0) throw new Error("unsafe plan")
```

## References

### ErrorReportPlanInput

Re-exports [ErrorReportPlanInput](index.md#errorreportplaninput)

***

### planErrorReport

Re-exports [planErrorReport](index.md#planerrorreport)

***

### PlannedFile

Re-exports [PlannedFile](index.md#plannedfile)
