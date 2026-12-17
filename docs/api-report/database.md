# database

## Interfaces

### DatabaseErrorDriver

The contract for a database that is not built in: it says whether a driver error is its own and which of the
database definitions it means. Check an implementation with the cases in `@maverickcer/error-cap/conformance`.

#### Properties

##### contract

```ts
readonly contract: 1;
```

The contract version.

##### name

```ts
readonly name: string;
```

A lower-case name, used in the parser id and in diagnostics.

#### Methods

##### errorName()

```ts
errorName(code, fields): 
  | "CONNECTION_FAILED"
  | "UNIQUE_VIOLATION"
  | "CONSTRAINT_VIOLATION"
  | "SERIALIZATION_FAILURE"
  | "DEADLOCK"
  | "RESOURCE_EXHAUSTED"
  | "BUSY"
  | undefined;
```

The name in `databaseErrors` for a driver error, or undefined when the error is not this database's.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `code` | `string` | The error's own `code` string. |
| `fields` | `ReadonlyMap`\<`string`, `unknown`\> | The error's own data properties. |

###### Returns

  \| `"CONNECTION_FAILED"`
  \| `"UNIQUE_VIOLATION"`
  \| `"CONSTRAINT_VIOLATION"`
  \| `"SERIALIZATION_FAILURE"`
  \| `"DEADLOCK"`
  \| `"RESOURCE_EXHAUSTED"`
  \| `"BUSY"`
  \| `undefined`

***

### DatabaseParserOptions

Options for [createDatabaseErrorParser](#createdatabaseerrorparser).

#### Properties

##### driver

```ts
readonly driver: 
  | DatabaseDriver
  | DatabaseErrorDriver;
```

The driver whose error codes to read. A bare SQLSTATE is ambiguous, so the caller names it.

##### id?

```ts
readonly optional id?: string;
```

The parser id, shown in diagnostics and used to find the parser in a registry.

###### Default Value

`database.<driver>`, for example "database.postgres".

##### priority?

```ts
readonly optional priority?: number;
```

The parser order. Parsers with a higher number run first.

###### Default Value

```ts
80
```

## Type Aliases

### DatabaseDefinition

```ts
type DatabaseDefinition = typeof databaseErrors[keyof typeof databaseErrors];
```

The definitions the database parser can return.

***

### DatabaseDriver

```ts
type DatabaseDriver = "postgres" | "sqlite" | "mysql";
```

The database drivers whose error codes the parser understands.

## Variables

### databaseErrors

```ts
const databaseErrors: Readonly<{
  BUSY: ErrorDefinition<"DATABASE", "BUSY">;
  CONNECTION_FAILED: ErrorDefinition<"DATABASE", "CONNECTION_FAILED">;
  CONSTRAINT_VIOLATION: ErrorDefinition<"DATABASE", "CONSTRAINT_VIOLATION">;
  DEADLOCK: ErrorDefinition<"DATABASE", "DEADLOCK">;
  RESOURCE_EXHAUSTED: ErrorDefinition<"DATABASE", "RESOURCE_EXHAUSTED">;
  SERIALIZATION_FAILURE: ErrorDefinition<"DATABASE", "SERIALIZATION_FAILURE">;
  UNIQUE_VIOLATION: ErrorDefinition<"DATABASE", "UNIQUE_VIOLATION">;
}>;
```

The database definitions the parser can return: connection failure, unique and other constraint violations,
serialization failure, deadlock, resource exhaustion and busy.

## Functions

### createDatabaseErrorParser()

```ts
function createDatabaseErrorParser(options): ErrorParser<DatabaseDefinition>;
```

Creates a parser for structured driver errors from Postgres, SQLite or MySQL. SQL text, parameters and the
Postgres `detail` field are never read. Use it so a duplicate key becomes a stable, user-safe conflict error.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`DatabaseParserOptions`](#databaseparseroptions) | The driver to read and, optionally, the parser id and priority. |

#### Returns

[`ErrorParser`](index.md#errorparser)\<[`DatabaseDefinition`](#databasedefinition)\>

A parser to pass to `createNormalizer` in the `parsers` option.

#### Throws

TypeError when `driver` is missing, is not one of the three names, or is a driver that lacks a member.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.
Only the constraint, table and schema names go to diagnostics, as metadata. They never reach the public data.

#### Example

```ts
import { createNormalizer } from "@maverickcer/error-cap"
import { createDatabaseErrorParser } from "@maverickcer/error-cap/database"

const normalizer = createNormalizer({ parsers: [createDatabaseErrorParser({ driver: "postgres" })] })
const failure = Object.assign(new Error("duplicate key"), {
  code: "23505",
  severity: "ERROR",
  constraint: "users_email_key",
})
console.log(normalizer.normalize(failure).identity.code) // "DATABASE.UNIQUE_VIOLATION"
```
