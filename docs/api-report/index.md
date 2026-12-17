# index

## Classes

### DefinitionRegistry

Looks up registered definitions by code, alias and version. Each normalizer owns one, and it always includes the `CORE` definitions.

#### Constructors

##### Constructor

```ts
new DefinitionRegistry(sources?): DefinitionRegistry;
```

###### Parameters

| Parameter | Type | Default value |
| ------ | ------ | ------ |
| `sources` | readonly ( \| [`ErrorDefinition`](#errordefinition)\<`string`, `string`\> \| \{ `definitions`: readonly [`ErrorDefinition`](#errordefinition)\<`string`, `string`\>[]; \})[] | `[]` |

###### Returns

[`DefinitionRegistry`](#definitionregistry)

#### Methods

##### find()

```ts
find(code, version?): ErrorDefinition<string, string> | undefined;
```

Exact version when given, otherwise the highest registered version. A code may also be an alias, which finds
the newest version that declares it.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `code` | `string` | The full code or an alias. |
| `version?` | `number` | The version to find. |

###### Returns

[`ErrorDefinition`](#errordefinition)\<`string`, `string`\> \| `undefined`

The definition, or undefined when none matches.

***

### ParserRegistry

Instance-scoped parser registry. Normalization works from a frozen snapshot.

#### Constructors

##### Constructor

```ts
new ParserRegistry(initial?): ParserRegistry;
```

###### Parameters

| Parameter | Type | Default value |
| ------ | ------ | ------ |
| `initial` | readonly [`ErrorParser`](#errorparser)\<[`ErrorDefinition`](#errordefinition)\<`string`, `string`\>\>[] | `[]` |

###### Returns

[`ParserRegistry`](#parserregistry)

#### Methods

##### has()

```ts
has(id): boolean;
```

Checks whether a parser id is registered.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `id` | `string` | The parser id. |

###### Returns

`boolean`

True when the id is registered.

##### register()

```ts
register(parser): this;
```

Adds a parser. Throws `TypeError` for a bad id, missing functions, a non-finite priority or a duplicate id.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `parser` | [`ErrorParser`](#errorparser) | The parser to add. |

###### Returns

`this`

This registry, so calls chain.

##### remove()

```ts
remove(id): boolean;
```

Removes a parser by id.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `id` | `string` | The parser id. |

###### Returns

`boolean`

True when a parser was removed.

##### snapshot()

```ts
snapshot(): readonly ErrorParser<ErrorDefinition<string, string>>[];
```

Parsers in resolution order: priority descending, then id ascending.

###### Returns

readonly [`ErrorParser`](#errorparser)\<[`ErrorDefinition`](#errordefinition)\<`string`, `string`\>\>[]

## Interfaces

### AbortSignalLike

The part of `AbortSignal` that tryCatch uses, so no DOM types are needed.

#### Properties

##### aborted

```ts
readonly aborted: boolean;
```

True once the signal has fired.

#### Methods

##### addEventListener()

```ts
addEventListener(type, listener): void;
```

Registers `listener` to run when the signal fires.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `type` | `"abort"` |
| `listener` | () => `void` |

###### Returns

`void`

##### removeEventListener()

```ts
removeEventListener(type, listener): void;
```

Removes a listener added with `addEventListener`.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `type` | `"abort"` |
| `listener` | () => `void` |

###### Returns

`void`

***

### CancellationParserOptions

Input for `createCancellationParser`.

#### Properties

##### id

```ts
readonly id: string;
```

The parser id; unique within a registry, lower-case, for example `app-cancel`.

##### isCancellation

```ts
readonly isCancellation: (input, context) => boolean;
```

Explicit structured evidence that this value is a cancellation. Never match on message text.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `input` | `unknown` |
| `context` | [`ParserContext`](#parsercontext) |

###### Returns

`boolean`

##### priority?

```ts
readonly optional priority?: number;
```

Higher runs first.

###### Default Value

```ts
0
```

***

### CatalogProblem

One gap or mistake that `verifyCatalog` found in a message catalog.

#### Properties

##### detail?

```ts
readonly optional detail?: string;
```

Extra detail: the placeholder name, or the two codes that share an id.

##### kind

```ts
readonly kind: 
  | "missing-developer-fix"
  | "missing-translation"
  | "missing-default"
  | "undeclared-placeholder"
  | "unknown-id"
  | "duplicate-id";
```

What is wrong with the id.

##### locale?

```ts
readonly optional locale?: string;
```

The language tag the problem concerns, when it is about one language.

##### messageId

```ts
readonly messageId: string;
```

The message id or troubleshooting id the problem concerns.

***

### ClientError

What a browser or mobile client receives. It never holds the real message, the stack or any diagnostic data.

#### Properties

##### category

```ts
readonly category: string;
```

The error's category, for example `not-found`.

##### code

```ts
readonly code: string;
```

The error's identity code, for example `ORDERS.NOT_FOUND`.

##### correlationId?

```ts
readonly optional correlationId?: string;
```

The error's correlation id, at most 128 characters, so a user can quote it to support. Present when the error's
context has one.

##### fields?

```ts
readonly optional fields?: readonly FieldProblem[];
```

Failing field paths, so the client can show a message by each field and a summary.

##### message

```ts
readonly message: string;
```

Localized text when the server has a message map; otherwise the default-language text.

##### messageId?

```ts
readonly optional messageId?: string;
```

Present when the client should translate: no server map, or `keepMessageId`.

##### parameters?

```ts
readonly optional parameters?: Readonly<Record<string, ParameterValue>>;
```

The declared parameters, when the error has any.

##### retry

```ts
readonly retry: RetryMetadata;
```

Whether and when to retry. The reason stays on the server.

##### troubleshooting?

```ts
readonly optional troubleshooting?: {
  action: TroubleshootingAction;
  id?: string;
  text?: string;
};
```

What the reader can do. Present when the error has troubleshooting.

###### action

```ts
readonly action: TroubleshootingAction;
```

The next step, for example `fix-input`.

###### id?

```ts
readonly optional id?: string;
```

The troubleshooting message id. Sent under the same rule as `messageId`.

###### text?

```ts
readonly optional text?: string;
```

Localized help text. Present only when the server resolved it.

***

### ClientErrorOptions

Options for [toClientError](#toclienterror). The locale and value fields come from [ResolveRequest](#resolverequest).

#### Extends

- [`ResolveRequest`](#resolverequest)

#### Extended by

- [`ProblemDetailsOptions`](http.md#problemdetailsoptions)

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

[`ResolveRequest`](#resolverequest).[`acceptLanguage`](#acceptlanguage-1)

##### keepMessageId?

```ts
readonly optional keepMessageId?: boolean;
```

Send the id even when the server localized the text.

###### Default Value

```ts
false
```

##### locales?

```ts
readonly optional locales?: readonly string[];
```

Preferred locales, best first.

###### Default Value

undefined, so `acceptLanguage` is read, then the default locale applies.

###### Inherited from

[`ResolveRequest`](#resolverequest).[`locales`](#locales-1)

##### resolver?

```ts
readonly optional resolver?: MessageResolver;
```

The server's message map. With it the text is localized here and the message id is left out (the text replaces
it); without it the client gets the id to translate itself.

###### Default Value

undefined, so the client gets `messageId` and the default-language message.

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

[`ResolveRequest`](#resolverequest).[`values`](#values-2)

***

### DeprecationInfo

Marks an error as retired, so callers can move to its replacement.

#### Properties

##### replacedBy?

```ts
readonly optional replacedBy?: string;
```

The code that replaces it.

##### retired?

```ts
readonly optional retired?: boolean;
```

The code is no longer emitted.

##### since

```ts
readonly since: string;
```

The package version that deprecated it.

***

### DiagnosticErrorData

Server-side detail that can hold sensitive text. It is redacted, and it never goes to a client.

#### Properties

##### docs?

```ts
readonly optional docs?: string;
```

A page that explains the error. Server side only.

##### fix?

```ts
readonly optional fix?: string;
```

What the developer should do to fix it, in plain words. Server side only.

##### message?

```ts
readonly optional message?: string;
```

The real message of the thrown value, redacted.

##### metadata?

```ts
readonly optional metadata?: Readonly<Record<string, JsonValue>>;
```

Extra named facts from the parser, limited in count and size.

##### origin?

```ts
readonly optional origin?: ErrorOrigin;
```

Where in the code the error was raised.

##### originalCode?

```ts
readonly optional originalCode?: string;
```

The code the source used, before it was mapped to this error.

##### provider?

```ts
readonly optional provider?: string;
```

The provider that raised the error, such as `stripe`.

##### snippet?

```ts
readonly optional snippet?: SourceSnippet;
```

The source text around the origin.

##### source?

```ts
readonly optional source?: string;
```

Which parser or adapter recognized the error.

##### stack?

```ts
readonly optional stack?: string;
```

The stack trace, redacted. Absent when stacks are turned off.

##### thrownType?

```ts
readonly optional thrownType?: string;
```

The class name or `typeof` of the thrown value, such as `TypeError`. Matches `^[A-Za-z][A-Za-z0-9_.]{0,63}$`.

***

### EnrichOptions

Input for `enrichError`.

#### Properties

##### conflict?

```ts
readonly optional conflict?: ContextConflict;
```

What to do when a key already holds a different value.

###### Default Value

```ts
"keep", so the existing trusted value wins.
```

##### limits?

```ts
readonly optional limits?: Partial<ResourceLimits>;
```

Overrides for the resource limits applied to the new context values.

###### Default Value

```ts
DEFAULT_LIMITS
```

##### redaction?

```ts
readonly optional redaction?: RedactionPolicy;
```

Redaction applied to the new context values.

###### Default Value

```ts
DEFAULT_REDACTION
```

***

### ErrorCatalog

A frozen set of definitions for one namespace, made by `defineErrorCatalog`.
Pass it to the `definitions` option so its errors resolve.

#### Type Parameters

| Type Parameter |
| ------ |
| `Ns` *extends* `string` |
| `E` *extends* `Readonly`\<`Record`\<`string`, [`ErrorDefinition`](#errordefinition)\>\> |

#### Properties

##### definitions

```ts
readonly definitions: readonly ErrorDefinition<string, string>[];
```

The same definitions as a list.

##### errors

```ts
readonly errors: E;
```

The definitions keyed by their short code.

##### namespace

```ts
readonly namespace: Ns;
```

The namespace every entry belongs to.

***

### ErrorContext

Where and for whom an error happened. The caller supplies it; error-cap never invents ids.

#### Properties

##### correlationId?

```ts
readonly optional correlationId?: string;
```

The id that ties related requests together.

##### domain?

```ts
readonly optional domain?: string;
```

The business domain.

##### feature?

```ts
readonly optional feature?: string;
```

The product feature.

##### operation?

```ts
readonly optional operation?: string;
```

The operation being performed.

##### package?

```ts
readonly optional package?: string;
```

The package that raised the error.

##### provider?

```ts
readonly optional provider?: string;
```

The external provider involved.

##### requestId?

```ts
readonly optional requestId?: string;
```

The id of the request.

##### resourceId?

```ts
readonly optional resourceId?: string;
```

The id of the resource the error concerns.

##### timestamp?

```ts
readonly optional timestamp?: string;
```

When it happened, in ISO 8601, from a clock the caller supplies. A time of day needs `Z` or an offset.

##### traceId?

```ts
readonly optional traceId?: string;
```

The distributed trace id.

***

### ErrorDefinition

A frozen, validated error declaration made by `defineError`.
Parsers return it, and `create` builds throwable errors from it. Objects not made by `defineError` are rejected.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| `Ns` *extends* `string` | `string` |
| `Code` *extends* `string` | `string` |

#### Properties

##### alias?

```ts
readonly optional alias?: string;
```

An older code this error is also known by.

##### audience

```ts
readonly audience: "user" | "maintainer";
```

Who the text is for. A maintainer error publishes no values.

##### category

```ts
readonly category: ErrorCategory | `${string}:${string}`;
```

What kind of failure this is.

##### context?

```ts
readonly optional context?: string;
```

A note for translators.

##### deprecated?

```ts
readonly optional deprecated?: DeprecationInfo;
```

Deprecation notice, when the definition is deprecated.

##### developerFix?

```ts
readonly optional developerFix?: string;
```

What a developer does to fix this error. Diagnostics only.

##### developerMessage?

```ts
readonly optional developerMessage?: string;
```

A template for `diagnostics.message`. Diagnostics only.

##### diagnosticMetadataKeys?

```ts
readonly optional diagnosticMetadataKeys?: readonly string[];
```

When set, only these diagnostic metadata keys are kept.

##### docs?

```ts
readonly optional docs?: string;
```

A page that explains the error.

##### groups

```ts
readonly groups: readonly string[];
```

Dashboard groups, de-duplicated.

##### httpStatus?

```ts
readonly optional httpStatus?: number;
```

The status the owner suggests; applied only through `httpStatusFrom`.

##### identity

```ts
readonly identity: ErrorIdentity<`${Ns}.${Code}`>;
```

The namespace, full code (`NAMESPACE.CODE`) and version.

##### level

```ts
readonly level: ErrorLevel;
```

How serious it is for the people running the system.

##### messageId

```ts
readonly messageId: string;
```

The i18n key for the message.

##### namespace

```ts
readonly namespace: Ns;
```

The namespace, such as `PAYMENT`.

##### owner?

```ts
readonly optional owner?: string;
```

Who owns the definition.

##### parameters

```ts
readonly parameters: Readonly<Record<string, ParameterSpec>>;
```

The parameters this error may carry publicly, by name.

##### publicMessage

```ts
readonly publicMessage: string;
```

The safe default-language message.

##### retry

```ts
readonly retry: RetryMetadata;
```

Default retry advice.

##### shortCode

```ts
readonly shortCode: Code;
```

The code without the namespace, such as `INSUFFICIENT_FUNDS`.

##### since?

```ts
readonly optional since?: string;
```

The first package version that emits this error.

##### summary?

```ts
readonly optional summary?: string;
```

A one-paragraph summary for the error report.

##### surfaces

```ts
readonly surfaces: readonly ("thrown" | "returned" | "experienced")[];
```

Where the error shows up for the package's users.

##### title?

```ts
readonly optional title?: string;
```

A page title for the error report.

##### troubleshooting?

```ts
readonly optional troubleshooting?: {
  action: TroubleshootingAction;
  id: string;
  text: string;
};
```

What the reader can do. Absent when there is nothing for them to do.

###### action

```ts
readonly action: TroubleshootingAction;
```

The kind of next step.

###### id

```ts
readonly id: string;
```

The i18n key for `text`.

###### text

```ts
readonly text: string;
```

The default-language advice.

#### Methods

##### create()

```ts
create(init?): Error;
```

Builds a throwable `Error` that carries this identity as own data properties.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `init?` | [`ErrorInit`](#errorinit) |

###### Returns

`Error`

***

### ErrorFilter

Narrows `entries` to the errors you want. Every field you set must match.

#### Properties

##### category?

```ts
readonly optional category?: string;
```

Keep errors with this exact category.

###### Default Value

```ts
undefined, so every category is shown.
```

##### code?

```ts
readonly optional code?: string;
```

Keep errors with this exact code.

###### Default Value

```ts
undefined, so every code is shown.
```

##### group?

```ts
readonly optional group?: string;
```

Keep errors in this group or in a sub-group, so `payments` also matches `payments:refunds`.

###### Default Value

```ts
undefined, so every group is shown.
```

##### minLevel?

```ts
readonly optional minLevel?: ErrorLevel;
```

Show this level and above. `info` hides trace and debug; `error` hides user mistakes.

###### Default Value

```ts
undefined, so every level is shown.
```

***

### ErrorIdentity

The stable identity of an error: who owns it, its full code and the version of its meaning.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| `C` *extends* `string` | `string` |

#### Properties

##### code

```ts
readonly code: C;
```

Full stable code, `NAMESPACE.CODE`, for example `PAYMENT.INSUFFICIENT_FUNDS`.

##### namespace

```ts
readonly namespace: string;
```

Upper-case owner segment, for example `PAYMENT`.

##### version

```ts
readonly version: number;
```

Increase when the meaning of the code changes. Starts at 1.

***

### ErrorInit

Per-occurrence data for `ErrorDefinition.create`.
Every field is optional and is attached to the thrown error as an own data property.

#### Properties

##### aggregate?

```ts
readonly optional aggregate?: readonly NormalizedError<string>[];
```

Sibling failures, such as every wrong entry of a configuration, kept as the error's aggregate. Pass errors this
library built.

###### Default Value

```ts
None.
```

##### cause?

```ts
readonly optional cause?: unknown;
```

The underlying error, set as the standard `cause`.

###### Default Value

```ts
No cause.
```

##### details?

```ts
readonly optional details?: Readonly<Record<string, unknown>>;
```

Extra facts about this occurrence, kept in `diagnostics.metadata`. They never reach a client.

###### Default Value

```ts
None.
```

##### fields?

```ts
readonly optional fields?: readonly PublicFieldProblem[];
```

The failing fields. A path segment that is not an identifier or an array index is published as `"?"`, and a code
outside `PROBLEM_CODES` as `"invalid"`.

###### Default Value

```ts
None.
```

##### fix?

```ts
readonly optional fix?: string;
```

A developer instruction specific to this occurrence; replaces the definition's `developerFix` in diagnostics.

###### Default Value

```ts
None.
```

##### metadata?

```ts
readonly optional metadata?: Readonly<Record<string, unknown>>;
```

Extra diagnostic facts about this occurrence. They never reach a client.

###### Default Value

```ts
None.
```

##### parameters?

```ts
readonly optional parameters?: Readonly<Record<string, unknown>>;
```

Values for the parameters the definition declares. A value is filled into the message once and never read for
placeholders or escapes.

###### Default Value

```ts
None.
```

##### retry?

```ts
readonly optional retry?: RetryMetadata;
```

Retry advice for this occurrence; replaces the definition's.

###### Default Value

The definition's `retry`.

***

### ErrorOrigin

Where in the code the error was raised, from the first stack frame outside `node_modules` and runtime internals.

#### Properties

##### column

```ts
readonly column: number;
```

The column, counting from 1.

##### file

```ts
readonly file: string;
```

The file path or URL from the stack frame.

##### function?

```ts
readonly optional function?: string;
```

The function name, when the frame had one.

##### line

```ts
readonly line: number;
```

The line, counting from 1.

***

### ErrorParser

Recognizes one kind of thrown value and maps it to a definition.
Register parsers with `createParserRegistry` or the `parsers` option of `createNormalizer`.
A parser that throws or returns invalid output is skipped, and the next one runs.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| `D` *extends* [`ErrorDefinition`](#errordefinition) | [`ErrorDefinition`](#errordefinition) |

#### Properties

##### contract

```ts
readonly contract: 1;
```

The contract version.

##### id

```ts
readonly id: string;
```

Stable identifier, unique within a registry.

##### priority

```ts
readonly priority: number;
```

Higher runs first. Ties break by id in code-unit order.

##### produces?

```ts
readonly optional produces?: readonly D[];
```

The definitions this parser can return. Lets `tryCatch` type its errors.

#### Methods

##### match()

```ts
match(input, context): boolean;
```

Returns true when this parser should try to read the value. Keep it cheap and side-effect free.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `input` | `unknown` |
| `context` | [`ParserContext`](#parsercontext) |

###### Returns

`boolean`

##### parse()

```ts
parse(input, context): ParserResult | undefined;
```

Returns the result for a matched value, or undefined to let the next parser try.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `input` | `unknown` |
| `context` | [`ParserContext`](#parsercontext) |

###### Returns

[`ParserResult`](#parserresult) \| `undefined`

***

### ErrorReport

The list of every error one package declares, in a form you can commit, diff and publish.

#### Properties

##### errors

```ts
readonly errors: readonly ErrorReportEntry[];
```

The errors, sorted by code and then version.

##### package

```ts
readonly package: string;
```

The package name the errors belong to.

##### version?

```ts
readonly optional version?: string;
```

The package version, when the report was given one.

***

### ErrorReportEntry

One error in a published report: the definition fields a reader, a translator or a CI check needs.

#### Properties

##### alias?

```ts
readonly optional alias?: string;
```

A short stable name for the error, when the definition has one.

##### audience?

```ts
readonly optional audience?: "maintainer";
```

`"maintainer"` for an error that publishes no values. Absent for a user error.

##### category

```ts
readonly category: string;
```

The error category, for example `not-found`.

##### code

```ts
readonly code: string;
```

The error code, namespace and code joined by a dot, for example `ORDERS.NOT_FOUND`.

##### context?

```ts
readonly optional context?: string;
```

A note on when the error happens, when set.

##### deprecated?

```ts
readonly optional deprecated?: DeprecationInfo;
```

Present when the definition is deprecated.

##### developerFix?

```ts
readonly optional developerFix?: string;
```

What a developer does to fix it; server side only.

##### developerMessage?

```ts
readonly optional developerMessage?: string;
```

The template for `diagnostics.message`.

##### diagnosticMetadataKeys?

```ts
readonly optional diagnosticMetadataKeys?: readonly string[];
```

When set, only these diagnostic metadata keys are kept.

##### docs?

```ts
readonly optional docs?: string;
```

A link to the documentation for this error, when set.

##### groups

```ts
readonly groups: readonly string[];
```

Dashboard groups, formatted `package` or `package:feature`.

##### httpStatus?

```ts
readonly optional httpStatus?: number;
```

The HTTP status the owner suggests.

##### level

```ts
readonly level: string;
```

The log level of the definition.

##### message

```ts
readonly message: string;
```

The public message in the default language.

##### messageId

```ts
readonly messageId: string;
```

The key translators use to find the message text.

##### owner?

```ts
readonly optional owner?: string;
```

The team or person who owns the error, when set.

##### parameters

```ts
readonly parameters: Readonly<Record<string, ParameterSpec>>;
```

The declared public parameters. Their names are the placeholders the message texts may use.

##### retry

```ts
readonly retry: RetryMetadata;
```

Whether and how a caller may retry.

##### since?

```ts
readonly optional since?: string;
```

The first package version that emits the error.

##### summary?

```ts
readonly optional summary?: string;
```

A one-paragraph summary.

##### surfaces

```ts
readonly surfaces: readonly string[];
```

Where the error may be shown.

##### title?

```ts
readonly optional title?: string;
```

A page title.

##### troubleshooting

```ts
readonly troubleshooting: 
  | {
  action: TroubleshootingAction;
  id: string;
  text: string;
}
  | null;
```

What the reader can do next, or null when the definition gives no advice.

###### Union Members

###### Type Literal

```ts
{
  action: TroubleshootingAction;
  id: string;
  text: string;
}
```

###### action

```ts
readonly action: TroubleshootingAction;
```

The kind of step the reader takes.

###### id

```ts
readonly id: string;
```

The key translators use to find the troubleshooting text.

###### text

```ts
readonly text: string;
```

The troubleshooting text in the default language.

***

`null`

##### userFixable

```ts
readonly userFixable: boolean;
```

True when the reader can fix it themselves, for example by correcting a field.

##### version

```ts
readonly version: number;
```

The definition version; a changed meaning gets a new version.

***

### ErrorReportOptions

Input for `createErrorReport`.

#### Properties

##### omitCore?

```ts
readonly optional omitCore?: boolean;
```

Leave out the CORE errors every normalizer knows.

###### Default Value

```ts
false
```

##### package

```ts
readonly package: string;
```

The package name written into the report.

##### sources

```ts
readonly sources: readonly DefinitionSource[];
```

The definitions or catalogs to list. Two definitions with the same code and version throw.

##### version?

```ts
readonly optional version?: string;
```

The package version written into the report.

###### Default Value

```ts
undefined, so the report has no version field.
```

***

### ErrorReportPlanInput

Input for [planErrorReport](#planerrorreport).

#### Properties

##### baseUrl?

```ts
readonly optional baseUrl?: string;
```

The address of the folder the generated pages are published to. A page links its siblings by it.

###### Default Value

```ts
undefined, so pages link by relative file name.
```

##### package

```ts
readonly package: string;
```

The package name.

##### sources

```ts
readonly sources: readonly DefinitionSource[];
```

The definitions or catalogs to document. The `CORE` definitions are always included.

##### version?

```ts
readonly optional version?: string;
```

The package version.

###### Default Value

```ts
undefined, so the documents name no version.
```

***

### ErrorStore

An in-memory list of errors grouped by fingerprint, made by `createErrorStore`.

#### Properties

##### contract

```ts
readonly contract: 1;
```

The contract version.

##### onNormalized

```ts
readonly onNormalized: (error) => void;
```

Pass to `normalize`'s `hooks.onNormalized`.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `error` | [`NormalizedError`](#normalizederror) |

###### Returns

`void`

##### total

```ts
readonly total: () => number;
```

Total errors seen, including those whose entry was dropped.

###### Returns

`number`

#### Methods

##### clear()

```ts
clear(): void;
```

Drops every entry, resets the total to zero and notifies listeners.

###### Returns

`void`

##### entries()

```ts
entries(filter?): readonly StoredError[];
```

The stored errors that match `filter`, most recently seen first.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `filter?` | [`ErrorFilter`](#errorfilter) |

###### Returns

readonly [`StoredError`](#storederror)[]

##### subscribe()

```ts
subscribe(listener): () => void;
```

Calls `listener` after every change; returns the function that stops it.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `listener` | () => `void` |

###### Returns

() => `void`

***

### ErrorStoreOptions

Input for `createErrorStore`.

#### Properties

##### maxEntries?

```ts
readonly optional maxEntries?: number;
```

Most distinct fingerprints kept; the least recently seen is dropped first.

###### Default Value

```ts
200
```

##### now?

```ts
readonly optional now?: () => number;
```

A clock, for first and last seen. error-cap never reads the time itself.

###### Returns

`number`

###### Default Value

undefined, so entries have no `firstSeen` or `lastSeen`.

***

### FailOptions

Options for [fail](#fail) and the other calls that build an error from your own code.

#### Properties

##### context?

```ts
readonly optional context?: ErrorContext;
```

Trusted, explicitly supplied context for the error.

###### Default Value

```ts
No context.
```

##### diagnostics?

```ts
readonly optional diagnostics?: "authored" | "off";
```

"authored" keeps text your definitions and calls wrote, `metadata`, and each cause's type name and `code` (the code
only when it matches `^[A-Za-z0-9_.:-]{1,64}$`, after redaction). "off" builds no `diagnostics` block on the
error, its causes or its aggregate children.

###### Default Value

```ts
"authored"
```

##### groups?

```ts
readonly optional groups?: readonly string[];
```

Extra dashboard groups, `package` or `package:feature`.

###### Default Value

```ts
No extra groups.
```

##### limits?

```ts
readonly optional limits?: Partial<ResourceLimits>;
```

Bounds, such as `maxAggregateErrors` for a long list of problems.

###### Default Value

```ts
DEFAULT_LIMITS
```

##### normalizeCause?

```ts
readonly optional normalizeCause?: (thrown) => NormalizedError;
```

How to read `init.cause`. The default keeps only its type name and `code`: never its message or stack. An app that
wants more passes its normalizer: `(thrown) => normalizer.normalize(thrown)`.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `thrown` | `unknown` |

###### Returns

[`NormalizedError`](#normalizederror)

###### Default Value

```ts
undefined, so only the type name and code are kept.
```

##### onError?

```ts
readonly optional onError?: (error) => void;
```

Called once with the finished error. A throw is ignored.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `error` | [`NormalizedError`](#normalizederror) |

###### Returns

`void`

###### Default Value

```ts
No callback.
```

##### redaction?

```ts
readonly optional redaction?: RedactionPolicy;
```

Extra redaction on top of the mandatory baseline.

###### Default Value

```ts
The default redaction policy.
```

***

### FieldProblem

One failing field: where it is, what is wrong and its message id.

#### Extends

- [`PublicFieldProblem`](#publicfieldproblem)

#### Properties

##### code

```ts
readonly code: 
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
  | "check";
```

What is wrong with the field.

###### Inherited from

[`PublicFieldProblem`](#publicfieldproblem).[`code`](#code-6)

##### message?

```ts
readonly optional message?: string;
```

The interpolated text. Set only by [MessageResolver.resolve](#resolve), and only when text for `messageId` exists.

##### messageId

```ts
readonly messageId: string;
```

`validation.<code>`, the key translators use for this problem.

##### path

```ts
readonly path: readonly (string | number)[];
```

Identifier segments and array indexes, outermost first. Any other segment is `"?"`.

###### Inherited from

[`PublicFieldProblem`](#publicfieldproblem).[`path`](#path-2)

***

### MatchOptions

Options for [matchLocale](#matchlocale).

#### Properties

##### defaultLocale

```ts
readonly defaultLocale: string;
```

The locale returned when nothing requested is supported.

##### fallbacks?

```ts
readonly optional fallbacks?: Readonly<Record<string, readonly string[]>>;
```

Explicit chains that beat truncation, for example `{ "es-mx": ["es-419"] }`. Keys are lower-case.

###### Default Value

```ts
undefined, so only truncation applies.
```

***

### MessageResolver

Looks up text and builds localized messages for errors. Create one with [createMessageResolver](#createmessageresolver).

#### Properties

##### contract

```ts
readonly contract: 1;
```

The contract version.

##### supportedLocales

```ts
readonly supportedLocales: readonly string[];
```

Every locale that has text in the catalog, lower-case.

#### Methods

##### resolve()

```ts
resolve(error, request?): ResolvedMessage;
```

Message and troubleshooting for an error, in the reader's best language. Never throws and never returns empty text.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `error` | [`NormalizedError`](#normalizederror) |
| `request?` | [`ResolveRequest`](#resolverequest) |

###### Returns

[`ResolvedMessage`](#resolvedmessage)

##### text()

```ts
text(messageId, request?): 
  | {
  locale: string;
  text: string;
  via: "error" | "definition" | LocaleMatch;
}
  | undefined;
```

Text for one id: the catalog in the best locale, then the default locale, then the definition's English.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `messageId` | `string` |
| `request?` | [`ResolveRequest`](#resolverequest) |

###### Returns

###### Type Literal

```ts
{
  locale: string;
  text: string;
  via: "error" | "definition" | LocaleMatch;
}
```

###### locale

```ts
locale: string;
```

The locale of `text`, or `"und"` for a definition's English default.

###### text

```ts
text: string;
```

The interpolated text.

###### via

```ts
via: "error" | "definition" | LocaleMatch;
```

How the text was found.

***

`undefined`

***

### MessageResolverOptions

Options for [createMessageResolver](#createmessageresolver).

#### Properties

##### defaultLocale

```ts
readonly defaultLocale: string;
```

Used when none of the requested languages has text. Required, so a fallback always exists.

##### definitions?

```ts
readonly optional definitions?: readonly ErrorDefinition<string, string>[];
```

Definitions whose English text is the last resort for their ids.

###### Default Value

undefined, so an id missing from `messages` has no text.

##### fallbacks?

```ts
readonly optional fallbacks?: Readonly<Record<string, readonly string[]>>;
```

Explicit locale fallback chains, passed to [matchLocale](#matchlocale).

###### Default Value

```ts
undefined, so only truncation applies.
```

##### format?

```ts
readonly optional format?: (text, values, locale) => string;
```

Replaces the built-in `{name}` and `{$name}` interpolation, for example with your MessageFormat 2 formatter. A throw falls back to the built-in.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `text` | `string` |
| `values` | `Readonly`\<`Record`\<`string`, `string` \| `number` \| `boolean`\>\> |
| `locale` | `string` |

###### Returns

`string`

###### Default Value

```ts
undefined, so the built-in interpolation runs.
```

##### messages

```ts
readonly messages: MessageCatalog;
```

Text by message id then locale. Include translations of the troubleshooting ids too.

***

### NormalizedError

Any thrown value in one predictable shape, with public and diagnostic data kept apart.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| `C` *extends* `string` | `string` |

#### Properties

##### aggregate?

```ts
readonly optional aggregate?: {
  errors: readonly NormalizedError<string>[];
};
```

Aggregate children. These are siblings of a failed group, not causes.

###### errors

```ts
readonly errors: readonly NormalizedError<string>[];
```

The sibling errors of the failed group.

##### category

```ts
readonly category: ErrorCategory | `${string}:${string}`;
```

The kind of failure, from the built-in or a custom vocabulary.

##### causes

```ts
readonly causes: readonly NormalizedError<string>[];
```

Ordinary causal chain, nearest cause first.

##### context?

```ts
readonly optional context?: ErrorContext;
```

Request and feature ids the caller attached.

##### deprecated?

```ts
readonly optional deprecated?: DeprecationInfo;
```

Set when the definition is retired.

##### diagnostics?

```ts
readonly optional diagnostics?: DiagnosticErrorData;
```

Server-side data. Absent when diagnostics are off or the value was deserialized without them.

##### groups

```ts
readonly groups: readonly string[];
```

Named groups, `package` or `package:feature`, from the definition and from the consumer. Free for dashboards to filter on.

##### identity

```ts
readonly identity: ErrorIdentity<C>;
```

Who owns the error and its stable code.

##### level

```ts
readonly level: ErrorLevel;
```

How serious the error is. Use it to filter dashboards and pick a log level.

##### public

```ts
readonly public: PublicErrorData;
```

Data safe to send to a client.

##### retry

```ts
readonly retry: RetryMetadata;
```

Advice about retrying.

##### schemaVersion

```ts
readonly schemaVersion: number;
```

The serialized format version. Only version 1 can be read.

##### truncated?

```ts
readonly optional truncated?: readonly TruncationRecord[];
```

What was dropped to stay within the limits.

***

### NormalizeHooks

Observation callbacks for a normalizer. Each is optional, and a throw inside one is ignored.

#### Properties

##### onNormalized?

```ts
readonly optional onNormalized?: (error) => void;
```

Called once with the finished root error. A throw is ignored.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `error` | [`NormalizedError`](#normalizederror) |

###### Returns

`void`

##### onParserFailure?

```ts
readonly optional onParserFailure?: (info) => void;
```

Called when a parser throws or returns invalid output. A throw is ignored.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `info` | \{ `parserId`: `string`; \} |
| `info.parserId` | `string` |

###### Returns

`void`

***

### NormalizeOptions

Options for `createNormalizer` and `normalizeError`.
Every option is optional. Invalid values throw `TypeError` when the normalizer is created.

#### Extended by

- [`HttpNormalizeOptions`](fetch.md#httpnormalizeoptions)
- [`TryCatchOptions`](#trycatchoptions)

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

##### definitions?

```ts
readonly optional definitions?: readonly DefinitionSource[];
```

Definitions to register besides the built-in `CORE` ones: single definitions or catalogs.

###### Default Value

Only the `CORE` definitions.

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

##### groups?

```ts
readonly optional groups?: readonly string[] | ((definition) => readonly string[]);
```

Extra dashboard groups for every error this normalizer makes, or a function of the definition. Format `package` or `package:feature`.

###### Default Value

```ts
No extra groups.
```

##### hooks?

```ts
readonly optional hooks?: NormalizeHooks;
```

Callbacks for observing normalization. They cannot change the result.

###### Default Value

```ts
No hooks.
```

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

##### limits?

```ts
readonly optional limits?: Partial<ResourceLimits>;
```

Overrides for the resource limits. Each value must be a positive safe integer.

###### Default Value

```ts
The package default limits.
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

##### redaction?

```ts
readonly optional redaction?: RedactionPolicy;
```

Extra redaction on top of the mandatory baseline.

###### Default Value

```ts
The default redaction policy.
```

***

### Normalizer

A reusable normalizer made by `createNormalizer`. It holds one set of limits, definitions and parsers.

#### Properties

##### definitions

```ts
readonly definitions: DefinitionRegistry;
```

The registered definitions, including the `CORE` ones.

##### limits

```ts
readonly limits: ResourceLimits;
```

The resolved resource limits.

##### parsers

```ts
readonly parsers: ParserRegistry;
```

The parser registry in use.

#### Methods

##### normalize()

```ts
normalize(input, call?): NormalizedError;
```

Turns any thrown value into a normalized error. Never throws for any input.
It throws `TypeError` only for a `call.parser` id that is not registered or an invalid `call.context`.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | `unknown` | The value to normalize. |
| `call?` | \{ `context?`: [`ErrorContext`](#errorcontext); `parser?`: `string`; \} | Per-call overrides for the context and the forced parser id. |
| `call.context?` | [`ErrorContext`](#errorcontext) | - |
| `call.parser?` | `string` | - |

###### Returns

[`NormalizedError`](#normalizederror)

The frozen normalized error.

***

### ParserContext

What a parser may use to read an unknown value safely.
Every reader skips getters and shares one property budget with the rest of the pass.

#### Properties

##### limits

```ts
readonly limits: ResourceLimits;
```

The resolved resource limits for this normalization pass.

#### Methods

##### arrayLength()

```ts
arrayLength(value): number | undefined;
```

Length of an own array, or undefined when the value is not an array.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `value` | `unknown` |

###### Returns

`number` \| `undefined`

##### findDefinition()

```ts
findDefinition(code, version?): ErrorDefinition<string, string> | undefined;
```

Registered definition lookup for this normalizer.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `code` | `string` |
| `version?` | `number` |

###### Returns

[`ErrorDefinition`](#errordefinition)\<`string`, `string`\> \| `undefined`

##### inspect()

```ts
inspect(value): ReadonlyMap<string, unknown>;
```

Own data properties of an object, read without invoking getters. Bounded by the shared property budget.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `value` | `unknown` |

###### Returns

`ReadonlyMap`\<`string`, `unknown`\>

##### readArray()

```ts
readArray(value, max?): readonly unknown[] | undefined;
```

Own array elements read without invoking getters, or undefined when the value is not an array.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `value` | `unknown` |
| `max?` | `number` |

###### Returns

readonly `unknown`[] \| `undefined`

***

### ParserResult

What a parser returns for a value it recognizes.
Only `definition` is required; the rest add facts for this one occurrence.

#### Properties

##### aggregate?

```ts
readonly optional aggregate?: readonly unknown[];
```

Replaces the structurally found aggregate children when present.

##### causes?

```ts
readonly optional causes?: readonly unknown[];
```

Replaces the structurally found causes when present.

##### definition

```ts
readonly definition: ErrorDefinition;
```

The identity, category, public message and default retry come from this definition.

##### details?

```ts
readonly optional details?: Readonly<Record<string, unknown>>;
```

Extra facts about this failure, kept in `diagnostics.metadata`. They never reach a client.

##### diagnostics?

```ts
readonly optional diagnostics?: {
  fix?: string;
  message?: string;
  metadata?: Readonly<Record<string, unknown>>;
  originalCode?: string;
  provider?: string;
  source?: string;
  thrownMetadata?: Readonly<Record<string, unknown>>;
};
```

Server-side detail for this occurrence. It never reaches a client.

###### fix?

```ts
readonly optional fix?: string;
```

A developer instruction for this occurrence.

###### message?

```ts
readonly optional message?: string;
```

The original message of the thrown value.

###### metadata?

```ts
readonly optional metadata?: Readonly<Record<string, unknown>>;
```

Extra key-value facts for diagnostics. They must not repeat the thrown value's text.

###### originalCode?

```ts
readonly optional originalCode?: string;
```

The code the provider used before normalization.

###### provider?

```ts
readonly optional provider?: string;
```

The service or library that raised the error, such as `stripe`.

###### source?

```ts
readonly optional source?: string;
```

Where the error came from, such as a library or call site.

###### thrownMetadata?

```ts
readonly optional thrownMetadata?: Readonly<Record<string, unknown>>;
```

Facts that repeat the thrown value's own text. Kept only with `diagnostics: "full"`.

##### fields?

```ts
readonly optional fields?: readonly PublicFieldProblem[];
```

The failing fields. Paths and codes are reduced to the publishable form.

##### parameters?

```ts
readonly optional parameters?: Readonly<Record<string, unknown>>;
```

Values for the definition's declared parameters. Only those that fit their declarations are public.

##### retry?

```ts
readonly optional retry?: RetryMetadata;
```

Retry advice for this occurrence. Replaces the definition's default retry.

##### truncations?

```ts
readonly optional truncations?: readonly TruncationRecord[];
```

Information the parser dropped, recorded on the node so the loss is visible.

***

### PlannedFile

One generated document: a path relative to the output folder and its text.

#### Properties

##### path

```ts
readonly path: string;
```

The path, with `/` as the separator.

##### text

```ts
readonly text: string;
```

The file text, ending in a newline.

***

### PublicErrorData

The part of an error that is safe to send to a client.

#### Properties

##### fields?

```ts
readonly optional fields?: readonly PublicFieldProblem[];
```

The failing fields.

##### message

```ts
readonly message: string;
```

The definition's default-language message, its placeholders filled from the declared parameters.

##### messageId

```ts
readonly messageId: string;
```

A stable string any i18n tool can key on.

##### parameters?

```ts
readonly optional parameters?: Readonly<Record<string, ParameterValue>>;
```

The declared parameters whose values fit their declarations.

##### troubleshooting?

```ts
readonly optional troubleshooting?: TroubleshootingData;
```

What the reader can do about it; absent when there is nothing for them to do.

***

### PublicFieldProblem

One failing field as published: where it is and what is wrong.

#### Extended by

- [`FieldProblem`](#fieldproblem)

#### Properties

##### code

```ts
readonly code: 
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
  | "check";
```

What is wrong with the field.

##### path

```ts
readonly path: readonly (string | number)[];
```

Identifier segments and array indexes, outermost first. Any other segment is `"?"`.

***

### RedactionPolicy

A validated, frozen redaction policy from `createRedactionPolicy`. Pass it to serialization and snippet functions.

#### Properties

##### findValues

```ts
readonly findValues: (text) => readonly Span[];
```

Where the policy's `values`, in any of their forms, stand in `text`. A function, so that serializing a policy
writes none of them out.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `text` | `string` |

###### Returns

readonly `Span`[]

##### keys

```ts
readonly keys: ReadonlySet<string>;
```

Extra sensitive key names, lower-cased with punctuation removed.

##### paths

```ts
readonly paths: readonly readonly string[][];
```

Extra dotted paths, each split into its segments. `*` matches one segment.

##### patterns

```ts
readonly patterns: readonly RegExp[];
```

Extra patterns, each with the global flag set.

##### replacement

```ts
readonly replacement: string;
```

The text that replaces a redacted value.

##### shouldRedact

```ts
readonly shouldRedact: ((info) => boolean) | undefined;
```

The custom decision callback, when one was given.

***

### RedactionPolicyOptions

Redaction policy. Custom rules only ever add protection; the baseline cannot be turned off.

#### Properties

##### keys?

```ts
readonly optional keys?: readonly string[];
```

Extra sensitive key names, matched case-insensitively ignoring punctuation.

###### Default Value

`[]`

##### paths?

```ts
readonly optional paths?: readonly string[];
```

Dotted paths such as `public.details.card.number`; `*` matches one segment.

###### Default Value

`[]`

##### patterns?

```ts
readonly optional patterns?: readonly RegExp[];
```

Extra patterns applied to every string. Matches are replaced. A pattern without the `g` flag gets it.

###### Default Value

`[]`

##### replacement?

```ts
readonly optional replacement?: string;
```

The text that replaces a redacted value. At most 100 characters, else `createRedactionPolicy` throws.

###### Default Value

`"[REDACTED]"`

##### shouldRedact?

```ts
readonly optional shouldRedact?: (info) => boolean;
```

Return true to redact the value. A throw redacts the value.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `info` | \{ `key`: `string`; `path`: readonly `string`[]; `value`: `unknown`; \} |
| `info.key` | `string` |
| `info.path` | readonly `string`[] |
| `info.value` | `unknown` |

###### Returns

`boolean`

###### Default Value

```ts
undefined, so only the baseline and your other rules apply.
```

##### values?

```ts
readonly optional values?: readonly string[];
```

The app's own secrets, such as the values of its secret settings. Each is hidden wherever it stands, as written,
URL-encoded (also with `+` for a space) and, when it is 4 characters or more, in base64 and base64url.
Short or common values hide ordinary text too.

###### Default Value

`[]`

***

### ResolvedMessage

The result of [MessageResolver.resolve](#resolve): the reader's message, its locale, and optional help and field messages.

#### Properties

##### fields?

```ts
readonly optional fields?: readonly FieldProblem[];
```

Field paths for a validation error, so the client can place messages by the fields.

##### locale

```ts
readonly locale: string;
```

The locale `message` is in, or `"und"` when the text is the definition's English default.

##### message

```ts
readonly message: string;
```

The interpolated text in the chosen locale, or the error's own public message when no text was found.

##### messageId

```ts
readonly messageId: string;
```

The message id of the error.

##### troubleshooting?

```ts
readonly optional troubleshooting?: {
  action: TroubleshootingAction;
  id: string;
  locale?: string;
  text?: string;
};
```

The next step for the reader. Present when the error has troubleshooting.

###### action

```ts
readonly action: TroubleshootingAction;
```

What the reader should do.

###### id

```ts
readonly id: string;
```

The troubleshooting message id.

###### locale?

```ts
readonly optional locale?: string;
```

The locale of `text`, or `"und"` for a definition's English default.

###### text?

```ts
readonly optional text?: string;
```

The help text, when the catalog or a definition has it for this id.

##### via

```ts
readonly via: "error" | "definition" | LocaleMatch;
```

How the text was found: a locale match, `definition` for the English default, or `error` for the error's own message.

***

### ResolveRequest

What one reader asks for: their languages and any extra interpolation values.

#### Extended by

- [`ClientErrorOptions`](#clienterroroptions)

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

##### locales?

```ts
readonly optional locales?: readonly string[];
```

Preferred locales, best first.

###### Default Value

undefined, so `acceptLanguage` is read, then the default locale applies.

##### values?

```ts
readonly optional values?: Readonly<Record<string, string | number | boolean>>;
```

Extra or overriding interpolation values.

###### Default Value

```ts
undefined, so only the error's own public parameters are used.
```

***

### ResourceLimits

Hard bounds on the work error-cap does for one error. Anything cut is recorded in `truncated`.

#### Properties

##### maxAggregateErrors

```ts
readonly maxAggregateErrors: number;
```

Most children read from one aggregate.

##### maxCauseDepth

```ts
readonly maxCauseDepth: number;
```

Most causes followed in one chain.

##### maxErrorNodes

```ts
readonly maxErrorNodes: number;
```

Most errors read in one pass, causes and children included.

##### maxInspectedProperties

```ts
readonly maxInspectedProperties: number;
```

Most properties read in one pass.

##### maxMetadataEntries

```ts
readonly maxMetadataEntries: number;
```

Most metadata entries kept per error.

##### maxParserExecutions

```ts
readonly maxParserExecutions: number;
```

Most parser runs in one pass.

##### maxSerializedBytes

```ts
readonly maxSerializedBytes: number;
```

Largest serialized output, in bytes. The smallest possible error is about 400 bytes, so a lower limit is not met.

##### maxStringLength

```ts
readonly maxStringLength: number;
```

Longest string kept, in characters.

##### maxTraversalDepth

```ts
readonly maxTraversalDepth: number;
```

Deepest nesting read inside a value.

##### maxValidationIssues

```ts
readonly maxValidationIssues: number;
```

Most validation issues read from one result.

***

### RetryMetadata

Advice about retrying, from the error source.

#### Properties

##### reason?

```ts
readonly optional reason?: string;
```

Why the error is or is not retryable, in plain words.

##### retryable

```ts
readonly retryable: Retryability;
```

Whether a retry can succeed.

##### retryAfterMs?

```ts
readonly optional retryAfterMs?: number;
```

Milliseconds to wait before retrying, when the source gave a delay.

***

### SerializeOptions

Options for `serializeError`, `stringifyError` and `deserializeError`.

#### Properties

##### definitions?

```ts
readonly optional definitions?: readonly DefinitionSource[];
```

The definitions that say what the public data of a payload may hold. A public block this library did not make is
rebuilt from the definition that matches its code and version; with no match it is `CORE.UNKNOWN`'s public text.
The core definitions are always known.

###### Default Value

```ts
Only the core definitions.
```

##### diagnostics?

```ts
readonly optional diagnostics?: boolean;
```

Include the diagnostics block. Diagnostics are still redacted.

###### Default Value

```ts
false
```

##### limits?

```ts
readonly optional limits?: Partial<ResourceLimits>;
```

Overrides for the work bounds. `maxSerializedBytes` caps the output size.

###### Default Value

The default limits, where `maxSerializedBytes` is 65536.

##### redaction?

```ts
readonly optional redaction?: RedactionPolicy;
```

The policy applied while rebuilding the error.

###### Default Value

```ts
The baseline policy, with no custom rules.
```

***

### SourceSnippet

Source text around the origin: up to 100 characters on each side, and the exact character that triggered the error.

#### Properties

##### after

```ts
readonly after: string;
```

Up to 100 characters after it.

##### at

```ts
readonly at: string;
```

The exact character at the failing line and column.

##### before

```ts
readonly before: string;
```

Up to 100 characters before the failing character.

***

### StoredError

One row of the store: the latest error for a fingerprint plus how often it happened.

#### Properties

##### count

```ts
readonly count: number;
```

How many errors share this fingerprint.

##### error

```ts
readonly error: NormalizedError;
```

The most recent error with this fingerprint.

##### fingerprint

```ts
readonly fingerprint: string;
```

The key that groups errors that are the same problem.

##### firstSeen?

```ts
readonly optional firstSeen?: number;
```

When the first error with this fingerprint arrived. Present only when a clock was given.

##### lastSeen?

```ts
readonly optional lastSeen?: number;
```

When the latest error with this fingerprint arrived. Present only when a clock was given.

***

### TroubleshootingData

Plain-language help for the reader: an id for translation and the kind of action it asks for.

#### Properties

##### action

```ts
readonly action: TroubleshootingAction;
```

The kind of step the reader should take.

##### id

```ts
readonly id: string;
```

The message id of the help text, so it can be translated like any other message.

***

### TruncationRecord

Records that information was dropped, so a truncated tree is never mistaken for a complete one.

#### Properties

##### kind

```ts
readonly kind: TruncationKind;
```

The reason it was dropped.

##### omitted?

```ts
readonly optional omitted?: number;
```

How many items were dropped, when counted.

##### where?

```ts
readonly optional where?: string;
```

The path of the dropped part.

***

### TryCatchContext

What `work` receives when it is a function.

#### Properties

##### signal

```ts
readonly signal: AbortSignalLike;
```

Fires on the caller's abort or the timeout, so the work can stop too.

***

### TryCatchOptions

Options for [tryCatch](#trycatch). The normalization fields come from [NormalizeOptions](#normalizeoptions).

#### Extends

- [`NormalizeOptions`](#normalizeoptions)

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

[`NormalizeOptions`](#normalizeoptions).[`context`](#context-4)

##### definitions?

```ts
readonly optional definitions?: readonly DefinitionSource[];
```

Definitions to register besides the built-in `CORE` ones: single definitions or catalogs.

###### Default Value

Only the `CORE` definitions.

###### Inherited from

[`NormalizeOptions`](#normalizeoptions).[`definitions`](#definitions-2)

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

[`NormalizeOptions`](#normalizeoptions).[`diagnostics`](#diagnostics-2)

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

[`NormalizeOptions`](#normalizeoptions).[`groups`](#groups-4)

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

[`NormalizeOptions`](#normalizeoptions).[`hooks`](#hooks)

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

[`NormalizeOptions`](#normalizeoptions).[`includeStack`](#includestack)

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

[`NormalizeOptions`](#normalizeoptions).[`limits`](#limits-2)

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

[`NormalizeOptions`](#normalizeoptions).[`parser`](#parser)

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

[`NormalizeOptions`](#normalizeoptions).[`parsers`](#parsers)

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

[`NormalizeOptions`](#normalizeoptions).[`redaction`](#redaction-2)

##### serialize?

```ts
readonly optional serialize?: SerializeOptions;
```

Return the public serialized form of the error instead of the in-process one. Diagnostics follow `serialize.diagnostics`.

###### Default Value

```ts
undefined, so the in-process error is returned.
```

##### signal?

```ts
readonly optional signal?: AbortSignalLike;
```

Stops waiting with `CORE.CANCELLED` when it fires.

###### Default Value

```ts
undefined, so there is no cancellation.
```

##### timeoutMs?

```ts
readonly optional timeoutMs?: number;
```

Stops waiting with `CORE.TIMEOUT` after this many milliseconds; negative counts as 0; above 2,147,483,647 sets no timer.

###### Default Value

```ts
undefined, so there is no timeout.
```

***

### VerifyCatalogOptions

Input for `verifyCatalog`.

#### Properties

##### defaultLocale

```ts
readonly defaultLocale: string;
```

The language every id must have text in. Throws when it is not a language tag.

##### definitions

```ts
readonly definitions: readonly DefinitionSource[];
```

The definitions or catalogs whose ids the messages must cover.

##### locales?

```ts
readonly optional locales?: readonly string[];
```

Every locale that must have text for every id, besides the default locale.

###### Default Value

```ts
undefined, so only the default locale is required.
```

##### messages

```ts
readonly messages: MessageCatalog;
```

The translated texts to check, by id and language tag.

##### requireDeveloperFix?

```ts
readonly optional requireDeveloperFix?: boolean;
```

Also require `developerFix` on every definition whose troubleshooting action is not `fix-input`.

###### Default Value

```ts
false
```

## Type Aliases

### CodeOfDefinition

```ts
type CodeOfDefinition<D> = D extends ErrorDefinition<infer N, infer C> ? `${N}.${C}` : never;
```

The `NAMESPACE.CODE` string of one error definition, or `never` for anything else.

#### Type Parameters

| Type Parameter |
| ------ |
| `D` |

***

### CodeOfParsers

```ts
type CodeOfParsers<P> = P extends ParserRegistry ? string : P extends readonly infer Q[] ? Q extends ErrorParser<infer D> ? ErrorDefinition extends D ? string : CodeOfDefinition<D> : string : never;
```

The codes a parser registry can produce, taken from the parsers it holds.

#### Type Parameters

| Type Parameter |
| ------ |
| `P` |

***

### CodeOfSource

```ts
type CodeOfSource<S> = S extends ErrorCatalog<string, infer E> ? CodeOfDefinition<E[keyof E]> : CodeOfDefinition<S>;
```

The codes of one definition source: a single definition or every definition in a catalog.

#### Type Parameters

| Type Parameter |
| ------ |
| `S` |

***

### ContextConflict

```ts
type ContextConflict = "keep" | "replace" | "throw";
```

How `mergeContext` treats a key that already holds a different value. `keep` leaves the existing value, `replace`
takes the new one and `throw` raises an error.

***

### CustomCategory

```ts
type CustomCategory = `${string}:${string}`;
```

A namespaced extension category, written `owner:name`, for example `acme:billing`.

***

### DefinitionSource

```ts
type DefinitionSource = 
  | ErrorDefinition
  | {
  definitions: readonly ErrorDefinition[];
};
```

Something that supplies definitions: one definition, or a catalog or any object with a `definitions` list.

#### Union Members

[`ErrorDefinition`](#errordefinition)

***

##### Type Literal

```ts
{
  definitions: readonly ErrorDefinition[];
}
```

###### definitions

```ts
readonly definitions: readonly ErrorDefinition[];
```

The definitions this source supplies.

***

### DeserializeOptions

```ts
type DeserializeOptions = SerializeOptions;
```

Options for `deserializeError`. They are the same as the serialization options.

***

### DeserializeResult

```ts
type DeserializeResult = 
  | {
  error: NormalizedError;
  ok: true;
}
  | {
  error: NormalizedError;
  ok: false;
  reason: "unsupported-version" | "invalid" | "too-large" | "invalid-json";
};
```

What `deserializeError` returns. Check `ok` first. A failure still carries a valid `error`.

#### Union Members

##### Type Literal

```ts
{
  error: NormalizedError;
  ok: true;
}
```

###### error

```ts
readonly error: NormalizedError;
```

The rebuilt, redacted error.

###### ok

```ts
readonly ok: true;
```

True when the payload was read.

***

##### Type Literal

```ts
{
  error: NormalizedError;
  ok: false;
  reason: "unsupported-version" | "invalid" | "too-large" | "invalid-json";
}
```

###### error

```ts
readonly error: NormalizedError;
```

A valid error describing the failure. The rejected payload is not included.

###### ok

```ts
readonly ok: false;
```

False when the payload was rejected.

###### reason

```ts
readonly reason: "unsupported-version" | "invalid" | "too-large" | "invalid-json";
```

Why it was rejected: a schema version this build cannot read, a malformed shape, a payload over `maxSerializedBytes`, or text that is not JSON.

***

### DiagnosticsMode

```ts
type DiagnosticsMode = "full" | "authored" | "off";
```

How much a normalizer keeps of what was thrown.

***

### ErrOf

```ts
type ErrOf<R> = R extends readonly [undefined, infer E] ? E extends undefined ? never : E : never;
```

The error type of a failure pair.

#### Type Parameters

| Type Parameter |
| ------ |
| `R` |

***

### ErrorCategory

```ts
type ErrorCategory = 
  | "validation"
  | "authentication"
  | "authorization"
  | "payment"
  | "network"
  | "database"
  | "timeout"
  | "cancellation"
  | "configuration"
  | "conflict"
  | "not-found"
  | "rate-limit"
  | "resource-exhausted"
  | "unavailable"
  | "integrity"
  | "serialization"
  | "runtime"
  | "unknown";
```

The built-in category vocabulary (taxonomy version 1).

***

### ErrorCodesOf

```ts
type ErrorCodesOf<O> = 
  | `CORE.${keyof typeof coreErrors & string}`
  | O extends {
  timeoutMs: number;
} ? "CORE.TIMEOUT" | "CORE.UNSUPPORTED_RUNTIME" : never
  | O extends {
  definitions: readonly infer S[];
} ? CodeOfSource<S> : never
  | O extends {
  parsers: infer P;
} ? CodeOfParsers<P> : never;
```

The codes an error from `tryCatch` can carry, from the options: always the unknown, cancelled and invalid-input
cores; the timeout and runtime cores when `timeoutMs` is set; plus every registered definition and every definition
a parser declares in `produces`. A parser without `produces`, or a registry, widens it to `string`.

#### Type Parameters

| Type Parameter |
| ------ |
| `O` |

***

### ErrorDefinitionInput

```ts
type ErrorDefinitionInput<Ns, Code> = CommonDefinitionInput<Ns, Code> & 
  | {
  audience?: "user";
  publicMessage: string;
  troubleshooting: TroubleshootingInput | null;
}
  | {
  audience: "maintainer";
  publicMessage?: string;
  troubleshooting?: TroubleshootingInput | null;
};
```

What an author writes to declare one error.
Pass it to `defineError`. Optional fields get the defaults noted on each property.

With `audience: "maintainer"` the error needs no public text: a generic sentence is used, and the error publishes no
values: `init.parameters` and `init.fields` move to `diagnostics.metadata`.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| `Ns` *extends* `string` | `string` |
| `Code` *extends* `string` | `string` |

***

### ErrorLevel

```ts
type ErrorLevel = "trace" | "debug" | "info" | "warning" | "error" | "fatal";
```

Severity, named exactly like LogTape's levels so `logger[error.level](...)` works and a transport can filter on it.

***

### GuardOptions

```ts
type GuardOptions = FailOptions & {
  definition?: ErrorDefinition;
  signal?: AbortSignalLike;
  timeoutMs?: number;
};
```

Options for [guard](#guard): the options of [fail](#fail), a signal, a time limit and the code a throw gets.

#### Type Declaration

##### definition?

```ts
readonly optional definition?: ErrorDefinition;
```

The definition a throw or rejection gets, such as a package's own `STORE_FAILED`. The thrown value's type name and
`code` go to the diagnostics, never its text.

###### Default Value

`CORE.UNKNOWN`

##### signal?

```ts
readonly optional signal?: AbortSignalLike;
```

Stops waiting with `CORE.CANCELLED` when it fires.

###### Default Value

```ts
undefined, so there is no cancellation.
```

##### timeoutMs?

```ts
readonly optional timeoutMs?: number;
```

Stops waiting with `CORE.TIMEOUT` after this many milliseconds; negative counts as 0; above 2,147,483,647 sets no timer.

###### Default Value

```ts
undefined, so there is no timeout.
```

***

### JsonValue

```ts
type JsonValue = 
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | {
[key: string]: JsonValue;
};
```

A JSON-safe value.

***

### LocaleMatch

```ts
type LocaleMatch = "exact" | "fallback" | "language" | "default";
```

How a locale was chosen. `exact` is the requested tag, `fallback` an explicit fallback, `language` a truncated tag
and `default` the default locale.

***

### MessageCatalog

```ts
type MessageCatalog = Readonly<Record<string, Readonly<Record<string, string>>>>;
```

Text by message id, then by locale: `{ "payment.insufficient_funds": { en: "...", fr: "..." } }`.

***

### OkOf

```ts
type OkOf<R> = R extends readonly [infer T, undefined] ? T : never;
```

The data type of a success pair.

#### Type Parameters

| Type Parameter |
| ------ |
| `R` |

***

### ParameterSpec

```ts
type ParameterSpec = 
  | {
  type: "boolean";
}
  | {
  max?: number;
  min?: number;
  type: "integer" | "number";
}
  | {
  type: "date";
}
  | {
  type: "enum";
  values: readonly string[];
}
  | {
  maxLength?: number;
  reason: string;
  type: "text";
};
```

What a definition declares for one public parameter. A value that does not fit is left out of the public data; it is
never published as another type.

#### Union Members

##### Type Literal

```ts
{
  type: "boolean";
}
```

###### type

```ts
readonly type: "boolean";
```

`true` or `false`.

***

##### Type Literal

```ts
{
  max?: number;
  min?: number;
  type: "integer" | "number";
}
```

###### max?

```ts
readonly optional max?: number;
```

The largest value published.

###### Default Value

```ts
Below 1e12.
```

###### min?

```ts
readonly optional min?: number;
```

The smallest value published.

###### Default Value

```ts
Above -1e12.
```

###### type

```ts
readonly type: "integer" | "number";
```

A whole number (`integer`) or a finite number (`number`).

***

##### Type Literal

```ts
{
  type: "date";
}
```

###### type

```ts
readonly type: "date";
```

An ISO 8601 date, or a date and time with `Z` or an offset.

***

##### Type Literal

```ts
{
  type: "enum";
  values: readonly string[];
}
```

###### type

```ts
readonly type: "enum";
```

One of the listed texts.

###### values

```ts
readonly values: readonly string[];
```

The texts that may be published.

***

##### Type Literal

```ts
{
  maxLength?: number;
  reason: string;
  type: "text";
}
```

###### maxLength?

```ts
readonly optional maxLength?: number;
```

The most characters published, 1 to 2000. Longer text is cut.

###### Default Value

```ts
200
```

###### reason

```ts
readonly reason: string;
```

Why this text may reach a client.

###### type

```ts
readonly type: "text";
```

Free text, published as given with control characters removed.

***

### ParameterValue

```ts
type ParameterValue = boolean | number | string;
```

A published parameter value.

***

### ProblemCode

```ts
type ProblemCode = typeof PROBLEM_CODES[number];
```

One of [PROBLEM\_CODES](#problem_codes).

***

### Result

```ts
type Result<T, E> = readonly [T, undefined] | readonly [undefined, E];
```

`[data, undefined]` on success, `[undefined, error]` on failure. Check `error`, never `data`.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| `T` | - |
| `E` | [`NormalizedError`](#normalizederror) |

***

### Retryability

```ts
type Retryability = true | false | "unknown";
```

Whether trying the same call again can succeed. `"unknown"` means the source did not say.

***

### SerializedError

```ts
type SerializedError = NormalizedError;
```

The plain-JSON form of a normalized error. It has no prototypes and survives any JSON transport.

***

### TroubleshootingAction

```ts
type TroubleshootingAction = 
  | "retry"
  | "retry-later"
  | "wait"
  | "fix-input"
  | "check-connection"
  | "sign-in"
  | "use-another-method"
  | "contact-support";
```

What the reader can do about an error.

***

### TruncationKind

```ts
type TruncationKind = 
  | "cause-depth"
  | "circular"
  | "aggregate-count"
  | "error-count"
  | "string-length"
  | "incomplete-scan"
  | "metadata-entries"
  | "property-limit"
  | "traversal-depth"
  | "inspection-failed"
  | "parser-failed"
  | "parser-limit"
  | "redaction-failed"
  | "unsafe-key"
  | "validation-issues"
  | "output-size";
```

Why part of an error was dropped.

***

### TypedError

```ts
type TypedError<O> = NormalizedError<ErrorCodesOf<O>>;
```

The error type `tryCatch` returns for options `O`: a [NormalizedError](#normalizederror) whose code is [ErrorCodesOf](#errorcodesof).

#### Type Parameters

| Type Parameter |
| ------ |
| `O` |

## Variables

### CORE\_CALLBACK\_FAILED

```ts
const CORE_CALLBACK_FAILED: ErrorDefinition<"CORE", "CALLBACK_FAILED">;
```

A handler you gave `match` threw.

***

### CORE\_CANCELLED

```ts
const CORE_CANCELLED: ErrorDefinition<"CORE", "CANCELLED">;
```

The operation was cancelled, for example by an abort signal.

***

### CORE\_INTERNAL\_DEFECT

```ts
const CORE_INTERNAL_DEFECT: ErrorDefinition<"CORE", "INTERNAL_DEFECT">;
```

A package reached a state its own code rules out.

***

### CORE\_INVALID\_INPUT

```ts
const CORE_INVALID_INPUT: ErrorDefinition<"CORE", "INVALID_INPUT">;
```

The caller gave the library input it cannot use, so the request could not start.

***

### CORE\_TIMEOUT

```ts
const CORE_TIMEOUT: ErrorDefinition<"CORE", "TIMEOUT">;
```

The operation took longer than its time limit.

***

### CORE\_UNKNOWN

```ts
const CORE_UNKNOWN: ErrorDefinition<"CORE", "UNKNOWN">;
```

Nothing recognized the thrown value. Also the fallback when inspection fails.

***

### CORE\_UNSUPPORTED\_RUNTIME

```ts
const CORE_UNSUPPORTED_RUNTIME: ErrorDefinition<"CORE", "UNSUPPORTED_RUNTIME">;
```

The current runtime lacks a feature the call needs.

***

### coreErrors

```ts
const coreErrors: Readonly<{
  CALLBACK_FAILED: ErrorDefinition<"CORE", "CALLBACK_FAILED">;
  CANCELLED: ErrorDefinition<"CORE", "CANCELLED">;
  DESERIALIZATION_FAILED: ErrorDefinition<"CORE", "DESERIALIZATION_FAILED">;
  INTERNAL_DEFECT: ErrorDefinition<"CORE", "INTERNAL_DEFECT">;
  INVALID_INPUT: ErrorDefinition<"CORE", "INVALID_INPUT">;
  TIMEOUT: ErrorDefinition<"CORE", "TIMEOUT">;
  UNKNOWN: ErrorDefinition<"CORE", "UNKNOWN">;
  UNSUPPORTED_RUNTIME: ErrorDefinition<"CORE", "UNSUPPORTED_RUNTIME">;
  UNSUPPORTED_SCHEMA: ErrorDefinition<"CORE", "UNSUPPORTED_SCHEMA">;
}>;
```

The built-in `CORE` definitions, keyed by short code. Every normalizer knows them without registration.

***

### DEFAULT\_LIMITS

```ts
const DEFAULT_LIMITS: ResourceLimits;
```

The resource limits used when you pass none. They cap how much of a hostile or huge error is read, so
normalization stays bounded. Override single values with `resolveLimits`.

***

### ERROR\_LEVELS

```ts
const ERROR_LEVELS: readonly ErrorLevel[];
```

Every level from least to most severe.

***

### PROBLEM\_CODES

```ts
const PROBLEM_CODES: readonly ["invalid", "required", "taken", "mismatch", "string", "number", "integer", "boolean", "date", "array", "object", "literal", "picklist", "email", "url", "uuid", "non_empty", "min_length", "max_length", "length", "min_value", "max_value", "gt_value", "lt_value", "value", "regex", "starts_with", "ends_with", "includes", "check"];
```

The problem codes a field may carry. Each has the message id `validation.<code>`.

***

### READABLE\_SCHEMA\_VERSIONS

```ts
const READABLE_SCHEMA_VERSIONS: readonly number[];
```

Schema versions this build can read.

***

### SCHEMA\_VERSION

```ts
const SCHEMA_VERSION: 1 = 1;
```

The schema version written to every normalized error as `schemaVersion`. It is `1`.

***

### SNIPPET\_RADIUS

```ts
const SNIPPET_RADIUS: 100 = 100;
```

The characters kept on each side of the triggering character.

***

### TROUBLESHOOTING\_ACTIONS

```ts
const TROUBLESHOOTING_ACTIONS: readonly TroubleshootingAction[];
```

Every troubleshooting action, for validation and for building menus.

***

### WRITTEN\_SCHEMA\_VERSION

```ts
const WRITTEN_SCHEMA_VERSION: 1 = SCHEMA_VERSION;
```

Schema version this build writes.

## Functions

### all()

```ts
function all<R>(results): Result<{ -readonly [K in string | number | symbol]: OkOf<R[K]> }, 
  | NormalizedError<"CORE.INVALID_INPUT">
| ErrOf<R[number]>>;
```

Every value in order, or the first failure.

#### Type Parameters

| Type Parameter |
| ------ |
| `R` *extends* readonly [`Result`](#result)\<`unknown`, [`NormalizedError`](#normalizederror)\<`string`\>\>[] |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `results` | `R` | Result pairs, for example from several calls of your own. |

#### Returns

[`Result`](#result)\<\{ -readonly \[K in string \| number \| symbol\]: OkOf\<R\[K\]\> \}, 
  \| [`NormalizedError`](#normalizederror)\<`"CORE.INVALID_INPUT"`\>
  \| [`ErrOf`](#errof)\<`R`\[`number`\]\>\>

A success pair of the data in order, or the first failure pair. A thing that is not a pair gives `CORE.INVALID_INPUT`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { all, ok } from "@maverickcer/error-cap"

const [values] = all([ok(1), ok("a")])
```

***

### buildDefaultCatalog()

```ts
function buildDefaultCatalog(sources, locale?): MessageCatalog;
```

Builds the default-language catalog for a set of definitions: message text and troubleshooting text, keyed by id.
Hand it to translators as the source to copy from.

#### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `sources` | readonly [`DefinitionSource`](#definitionsource)[] | `undefined` | The definitions or catalogs to read. |
| `locale` | `string` | `"en"` | The language tag the texts are written in. |

#### Returns

[`MessageCatalog`](#messagecatalog)

A catalog mapping each message id and troubleshooting id to its text in `locale`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `locale` is not a language tag.

#### Example

```ts
import { buildDefaultCatalog, defineError } from "@maverickcer/error-cap"

const orderMissing = defineError({
 namespace: "ORDERS",
 code: "NOT_FOUND",
 category: "not-found",
 publicMessage: "We could not find that order.",
})
const catalog = buildDefaultCatalog([orderMissing], "en")
```

***

### catalogFromReport()

```ts
function catalogFromReport(report, locale?): MessageCatalog;
```

Builds the default-language catalog from a published report, so an app can translate a package's errors without
importing the package.

#### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `report` | [`ErrorReport`](#errorreport) | `undefined` | The report to read. |
| `locale` | `string` | `"en"` | The language tag the report's texts are written in. |

#### Returns

[`MessageCatalog`](#messagecatalog)

A catalog mapping each message id and troubleshooting id to its text in `locale`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `locale` is not a language tag.

#### Example

```ts
import { catalogFromReport, createErrorReport } from "@maverickcer/error-cap"

const report = createErrorReport({ package: "orders", sources: [] })
const catalog = catalogFromReport(report, "en")
```

***

### containsSecret()

```ts
function containsSecret(text, policy?): boolean;
```

Says whether `text` holds something the policy would replace: the same rules as redaction, without the result.

#### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `text` | `string` | `undefined` | The text to read. Text longer than 65,536 characters answers true, because it is not all read. |
| `policy` | [`RedactionPolicy`](#redactionpolicy) | `DEFAULT_REDACTION` | The rules to apply. |

#### Returns

`boolean`

True when redaction would replace any part of `text`, or when a rule of yours threw.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs. A false answer is not a promise that the text
holds no secret: redaction covers the kinds listed in `PRIVACY.md`.

#### Example

```ts
import { containsSecret, createRedactionPolicy } from "@maverickcer/error-cap"

const policy = createRedactionPolicy({ values: ["correct-horse-battery"] })
containsSecret("login failed for correct-horse-battery", policy) // true
```

#### Default Value

```ts
policy The baseline policy, with no custom rules.
```

***

### createCancellationParser()

```ts
function createCancellationParser(options): ErrorParser;
```

Builds a parser that maps your own cancellation evidence (for example a DOMException check) to CORE.CANCELLED.
Add it to a normalizer's `parsers`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`CancellationParserOptions`](#cancellationparseroptions) | The parser id, an optional priority and the evidence check. |

#### Returns

[`ErrorParser`](#errorparser)

A parser that matches when `isCancellation` returns true and always yields CORE.CANCELLED.

#### Throws

TypeError when the options or `isCancellation` are missing.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { createCancellationParser, createNormalizer } from "@maverickcer/error-cap"

const parser = createCancellationParser({
  id: "app-cancel",
  isCancellation: (input) => input instanceof Error && input.name === "AbortError",
})
const normalizer = createNormalizer({ parsers: [parser] })
```

***

### createErrorReport()

```ts
function createErrorReport(options): ErrorReport;
```

Lists every error a package declares. The output has no timestamps and is sorted by code and version, so
regenerating it gives the same bytes. Commit it and compare with `reportDrift`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`ErrorReportOptions`](#errorreportoptions) | The package name, optional version, the definition sources and whether to omit CORE errors. |

#### Returns

[`ErrorReport`](#errorreport)

A frozen report with one entry per definition.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws when two sources declare the same code and version.

#### Example

```ts
import { createErrorReport, defineError } from "@maverickcer/error-cap"

const orderMissing = defineError({
 namespace: "ORDERS",
 code: "NOT_FOUND",
 category: "not-found",
 publicMessage: "We could not find that order.",
})
const report = createErrorReport({ package: "orders", sources: [orderMissing] })
console.log(report.errors.map((e) => e.code))
```

***

### createErrorStore()

```ts
function createErrorStore(options?): ErrorStore;
```

An in-memory list of errors grouped by fingerprint, for a dev panel or dashboard. It sends nothing anywhere and
keeps nothing across restarts; production counting belongs to your log backend. Group by `fingerprint`, filter by
`level` and `groups`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`ErrorStoreOptions`](#errorstoreoptions) | The entry limit and an optional clock. |

#### Returns

[`ErrorStore`](#errorstore)

A store; pass its `onNormalized` to a normalizer's hooks.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `maxEntries` is not a positive safe integer. A listener that throws is ignored.

#### Example

```ts
import { createErrorStore, createNormalizer } from "@maverickcer/error-cap"

const store = createErrorStore({ maxEntries: 100, now: () => Date.now() })
const normalizer = createNormalizer({ hooks: { onNormalized: store.onNormalized } })
normalizer.normalize(new Error("boom"))
const rows = store.entries({ minLevel: "error" })
```

***

### createMessageResolver()

```ts
function createMessageResolver(options): MessageResolver;
```

Builds a [MessageResolver](#messageresolver) from a catalog, a default locale and optional definitions. Text comes from the
best matching locale, then the default locale, then a definition's English text.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`MessageResolverOptions`](#messageresolveroptions) | The catalog, the default locale and optional fallbacks, definitions and formatter. |

#### Returns

[`MessageResolver`](#messageresolver)

A resolver. It holds a copy of the catalog taken when it is created.

#### Throws

TypeError When `defaultLocale` is not a language tag.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { createMessageResolver, fromLocaleMaps } from "@maverickcer/error-cap"

const resolver = createMessageResolver({
  messages: fromLocaleMaps({ en: { "orders.not_found": "No order {id}." } }),
  defaultLocale: "en",
})
resolver.text("orders.not_found", { values: { id: 7 } })?.text // "No order 7."
```

***

### createNormalizer()

```ts
function createNormalizer(options?): Normalizer;
```

Creates a reusable normalizer with fixed limits, definitions, parsers and redaction.
Throws `TypeError` for invalid limits or groups. Build one at startup and reuse it.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`NormalizeOptions`](#normalizeoptions) | Normalizer options. |

#### Returns

[`Normalizer`](#normalizer)

A normalizer whose `normalize` method never throws for any input.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { createNormalizer } from "@maverickcer/error-cap"

const normalizer = createNormalizer({ includeStack: false })
const error = normalizer.normalize(new Error("boom"))
error.identity.code // "CORE.UNKNOWN"
```

***

### createParserRegistry()

```ts
function createParserRegistry(initial?): ParserRegistry;
```

Creates an empty parser registry, or one that starts with the given parsers.
Pass the result to `createNormalizer` to share one parser set across normalizers.

#### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `initial` | readonly [`ErrorParser`](#errorparser)\<[`ErrorDefinition`](#errordefinition)\<`string`, `string`\>\>[] | `[]` | Parsers to register first. Throws `TypeError` if any is invalid. |

#### Returns

[`ParserRegistry`](#parserregistry)

A new registry that holds only these parsers.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { createParserRegistry, coreErrors, type ErrorParser } from "@maverickcer/error-cap"

const parser: ErrorParser = {
  id: "my-app.timeout",
  priority: 10,
  match: (input) => input instanceof RangeError,
  parse: () => ({ definition: coreErrors.TIMEOUT }),
}
const registry = createParserRegistry([parser])
registry.has("my-app.timeout") // true
```

***

### createRedactionPolicy()

```ts
function createRedactionPolicy(options?): RedactionPolicy;
```

Builds a redaction policy. The baseline rules in `PRIVACY.md` always apply. Your rules only add protection.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`RedactionPolicyOptions`](#redactionpolicyoptions) | Extra keys, paths, patterns, your secret values, a decision callback and the replacement text. |

#### Returns

[`RedactionPolicy`](#redactionpolicy)

A frozen policy. Pass it as `redaction` to `serializeError` or as `policy` to `extractSnippet`.

#### Throws

TypeError when `replacement` is not a string of at most 100 characters, a key, path or value is not a non-empty string, or a pattern is not a `RegExp`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { createRedactionPolicy, serializeError, normalizeError } from "@maverickcer/error-cap"

const redaction = createRedactionPolicy({ keys: ["customerNote"], replacement: "[HIDDEN]" })
const json = serializeError(normalizeError(new Error("boom")), { redaction })
```

#### Default Value

options `{}`, which gives the baseline policy.

***

### defineError()

```ts
function defineError<Ns, Code>(input): ErrorDefinition<Ns, Code>;
```

Declares one error and returns its frozen definition.
Throws `TypeError` when the namespace, code, category, message, parameters, groups or retry are invalid.

#### Type Parameters

| Type Parameter |
| ------ |
| `Ns` *extends* `string` |
| `Code` *extends* `string` |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | [`ErrorDefinitionInput`](#errordefinitioninput)\<`Ns`, `Code`\> | The error declaration. |

#### Returns

[`ErrorDefinition`](#errordefinition)\<`Ns`, `Code`\>

The frozen definition. Its `create` method builds throwable errors.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { defineError } from "@maverickcer/error-cap"

const insufficientFunds = defineError({
  namespace: "PAYMENT",
  code: "INSUFFICIENT_FUNDS",
  category: "payment",
  publicMessage: "The balance is too low.",
  troubleshooting: { text: "Add funds and try again.", action: "retry" },
})
throw insufficientFunds.create()
```

***

### defineErrorCatalog()

```ts
function defineErrorCatalog<Ns, E>(input): ErrorCatalog<Ns, E>;
```

Groups definitions of one namespace into a catalog.
Throws `TypeError` when an entry was not made by `defineError`, has another namespace, or is keyed by a different code.

#### Type Parameters

| Type Parameter |
| ------ |
| `Ns` *extends* `string` |
| `E` *extends* `Readonly`\<`Record`\<`string`, [`ErrorDefinition`](#errordefinition)\<`string`, `string`\>\>\> |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | \{ `errors`: `E`; `namespace`: `Ns`; \} | The namespace and the definitions keyed by short code. |
| `input.errors` | `E` | - |
| `input.namespace` | `Ns` | - |

#### Returns

[`ErrorCatalog`](#errorcatalog)\<`Ns`, `E`\>

The frozen catalog.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { defineError, defineErrorCatalog } from "@maverickcer/error-cap"

const catalog = defineErrorCatalog({
  namespace: "PAYMENT",
  errors: {
    DECLINED: defineError({
      namespace: "PAYMENT",
      code: "DECLINED",
      category: "payment",
      publicMessage: "The payment was declined.",
      troubleshooting: null,
    }),
  },
})
catalog.errors.DECLINED.identity.code // "PAYMENT.DECLINED"
```

***

### defineErrors()

```ts
function defineErrors<Ns, I>(input): ErrorCatalog<Ns, { readonly [K in string | number | symbol]: ErrorDefinition<Ns, K & string> }>;
```

Declares a whole catalog from plain entries. Each key is the short code. `docs` of an entry defaults to
`docsBase + "/" + NAMESPACE.CODE`, and `groups` and `owner` default to the ones given here.
Throws `TypeError` when an entry is invalid, like `defineError`.

#### Type Parameters

| Type Parameter |
| ------ |
| `Ns` *extends* `string` |
| `I` *extends* `Readonly`\<`Record`\<`string`, \| `Omit`\<`CommonDefinitionInput`\<`string`, `string`\> & \{ `audience?`: `"user"`; `publicMessage`: `string`; `troubleshooting`: `TroubleshootingInput` \| `null`; \}, `"code"` \| `"namespace"`\> \| `Omit`\<`CommonDefinitionInput`\<`string`, `string`\> & \{ `audience`: `"maintainer"`; `publicMessage?`: `string`; `troubleshooting?`: `TroubleshootingInput` \| `null`; \}, `"code"` \| `"namespace"`\>\>\> |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | \{ `docsBase?`: `string`; `errors`: `I`; `groups?`: readonly `string`[]; `namespace`: `Ns`; `owner?`: `string`; \} | The namespace, optional shared `docsBase`, `groups` and `owner`, and the entries keyed by short code. |
| `input.docsBase?` | `string` | - |
| `input.errors` | `I` | - |
| `input.groups?` | readonly `string`[] | - |
| `input.namespace` | `Ns` | - |
| `input.owner?` | `string` | - |

#### Returns

[`ErrorCatalog`](#errorcatalog)\<`Ns`, \{ readonly \[K in string \| number \| symbol\]: ErrorDefinition\<Ns, K & string\> \}\>

The frozen catalog.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { defineErrors } from "@maverickcer/error-cap"

const catalog = defineErrors({
  namespace: "ORDERS",
  errors: {
    MISSING: { category: "not-found", publicMessage: "No such order.", troubleshooting: null },
  },
})
catalog.errors.MISSING.identity.code // "ORDERS.MISSING"
```

***

### definitionsFromReport()

```ts
function definitionsFromReport(report): readonly ErrorDefinition<string, string>[];
```

Rebuilds definitions from a published report, so an app can recognize a package's errors without importing the
package. The result goes to a normalizer's `definitions` option.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `report` | [`ErrorReport`](#errorreport) | The report to read. |

#### Returns

readonly [`ErrorDefinition`](#errordefinition)\<`string`, `string`\>[]

One definition per entry, in report order.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws when an entry is not a valid definition.

#### Example

```ts
import { createErrorReport, createNormalizer, definitionsFromReport } from "@maverickcer/error-cap"

const report = createErrorReport({ package: "orders", sources: [] })
const normalizer = createNormalizer({ definitions: definitionsFromReport(report) })
```

***

### deserializeError()

```ts
function deserializeError(input, options?): DeserializeResult;
```

Reads an untrusted payload, from an object or a JSON string. It never throws. A failure comes back as `ok: false`
with a valid error that describes it and does not include the rejected payload.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | `unknown` | The parsed object or the JSON text. |
| `options` | [`SerializeOptions`](#serializeoptions) | Whether to keep diagnostics, the limits and the redaction policy. |

#### Returns

[`DeserializeResult`](#deserializeresult)

`{ ok: true, error }` with the rebuilt error, or `{ ok: false, reason, error }`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { deserializeError, normalizeError, stringifyError } from "@maverickcer/error-cap"

const result = deserializeError(stringifyError(normalizeError(new Error("boom"))))
if (result.ok) console.log(result.error.identity.code)
```

#### Default Value

options `{}`, so diagnostics are left out.

***

### enrichError()

```ts
function enrichError(
   error, 
   context, 
   options?
): NormalizedError;
```

Returns a copy of `error` with extra trusted context. Identity, category, retry and causes are untouched, and the
original object is not mutated. Values pass through the same redaction as everything else.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `error` | [`NormalizedError`](#normalizederror) | The normalized error to copy. |
| `context` | [`ErrorContext`](#errorcontext) | The extra context: known string fields and an ISO 8601 timestamp (a time of day needs `Z` or an offset). |
| `options` | [`EnrichOptions`](#enrichoptions) | The conflict rule, limits and redaction. |

#### Returns

[`NormalizedError`](#normalizederror)

A frozen copy of `error` with the merged context.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `context` has an unknown key, a non-string value or a bad timestamp.

#### Example

```ts
import { enrichError, normalizeError } from "@maverickcer/error-cap"

const error = normalizeError(new Error("boom"))
const enriched = enrichError(error, { requestId: "req-42", operation: "checkout" })
```

***

### err()

```ts
function err<E>(error): readonly [undefined, E];
```

Builds a failure pair from an error you already have, such as one from `normalizeError`.

#### Type Parameters

| Type Parameter |
| ------ |
| `E` *extends* [`NormalizedError`](#normalizederror)\<`string`\> |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `error` | `E` | The normalized error. |

#### Returns

readonly \[`undefined`, `E`\]

A frozen `[undefined, error]`. Anything that is not a normalized error gives `CORE.INVALID_INPUT`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { err, normalizeError } from "@maverickcer/error-cap"

const [, error] = err(normalizeError(new Error("boom")))
```

***

### errorDocsUrl()

```ts
function errorDocsUrl(code, baseUrl): Result<string>;
```

The docs page of an error code: the cleaned base URL, `/`, then the code.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `code` | `string` | A well-formed code. |
| `baseUrl` | `string` | The base of your error pages. |

#### Returns

[`Result`](#result)\<`string`\>

The URL, or the error of the part that cannot be used. A malformed code never becomes part of a URL.

#### Remarks

Runtimes: any runtime with ES2022 and `URL`.

#### Example

```ts
import { errorDocsUrl } from "@maverickcer/error-cap"

declare const errorPages: string // the address of your error pages

const [url] = errorDocsUrl("APP.MISSING", errorPages)
```

***

### extractSnippet()

```ts
function extractSnippet(
   source, 
   line, 
   column, 
   policy?, 
   radius?
): SourceSnippet | undefined;
```

Cuts the source text around one position, so a developer sees exactly what ran. Secrets in the text are redacted.
The character at the position is in `at`, unless it is part of something redacted.

#### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `source` | `string` | `undefined` | The full text of the file named by the origin. |
| `line` | `number` | `undefined` | The 1-based line, as in a stack frame. |
| `column` | `number` | `undefined` | The 1-based column, as in a stack frame. |
| `policy` | [`RedactionPolicy`](#redactionpolicy) | `DEFAULT_REDACTION` | Redaction applied to the text before and after the position. |
| `radius` | `number` | `SNIPPET_RADIUS` | Characters kept on each side of the position. |

#### Returns

[`SourceSnippet`](#sourcesnippet) \| `undefined`

The frozen snippet with `before`, `at` and `after`. Undefined when the position is not a safe integer of 1 or more, or lies outside the text.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { extractSnippet, renderSnippet } from "@maverickcer/error-cap"

const snippet = extractSnippet("const a = 1\nthrow new Error(x)", 2, 7)
if (snippet !== undefined) console.log(renderSnippet(snippet))
```

#### Default Value

```ts
policy The baseline policy, with no custom rules.
```

#### Default Value

radius 100, the value of `SNIPPET_RADIUS`.

***

### fail()

```ts
function fail<N, C>(
   definition, 
   init?, 
   options?
): readonly [undefined, NormalizedError<`${N}.${C}`>];
```

Builds a failure pair from one of your definitions, without throwing anything.

#### Type Parameters

| Type Parameter |
| ------ |
| `N` *extends* `string` |
| `C` *extends* `string` |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `definition` | [`ErrorDefinition`](#errordefinition)\<`N`, `C`\> | The definition from `defineError`. |
| `init?` | [`ErrorInit`](#errorinit) | The parameters, fields, metadata, cause or fix of this occurrence. |
| `options?` | [`FailOptions`](#failoptions) | The context, redaction, diagnostics level and limits. The definition is registered for you. |

#### Returns

readonly \[`undefined`, [`NormalizedError`](#normalizederror)\<`` `${N}.${C}` ``\>\]

A frozen `[undefined, error]` whose code is the definition's. Nothing of the cause but its type and code
  is kept unless `options.normalizeCause` reads it.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { defineError, fail } from "@maverickcer/error-cap"

const Missing = defineError({
  namespace: "APP",
  code: "MISSING",
  category: "not-found",
  publicMessage: "No such order.",
  troubleshooting: null,
})
const [, error] = fail(Missing, { metadata: { orderId: "o1" } })
```

***

### fieldMessageMap()

```ts
function fieldMessageMap(fields): Readonly<Record<string, string>>;
```

`{ "address.0.street": "Enter a street" }`: field messages by dotted path, for `setCustomValidity` or an error summary.
The first message for a path wins. Fields without a message or a path are skipped.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `fields` | readonly [`FieldProblem`](#fieldproblem)[] \| `undefined` | The `fields` of a [ResolvedMessage](#resolvedmessage), or undefined. |

#### Returns

`Readonly`\<`Record`\<`string`, `string`\>\>

Messages by dotted path. Empty when there is nothing to show.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
const resolved = resolver.resolve(error, { locales: ["fr"] })
const byField = fieldMessageMap(resolved.fields)
```

***

### fieldProblems()

```ts
function fieldProblems(error): readonly FieldProblem[] | undefined;
```

The failing fields of a validation error: paths, codes and message ids, with no translation.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `error` | [`NormalizedError`](#normalizederror) | A normalized error whose public data holds `fields`. |

#### Returns

readonly [`FieldProblem`](#fieldproblem)[] \| `undefined`

One problem per field, or undefined when the error has none.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
const problems = fieldProblems(error)
problems?.map((p) => p.path.join("."))
```

***

### fingerprintOf()

```ts
function fingerprintOf(error): string;
```

Builds a stable key for grouping the same problem in logs and dashboards. The message is never used, since it varies.
The key is the code and version. It adds the source around the origin when known, which survives line shifts. Without
a snippet it adds the file name and function. For `CORE.UNKNOWN` it adds the error name (or thrown class) and original code, so unknown errors do not collapse into one.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `error` | [`NormalizedError`](#normalizederror) | The normalized error. |

#### Returns

`string`

The parts joined with `|`, such as `CORE.UNKNOWN@1|TypeError`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { fingerprintOf, normalizeError } from "@maverickcer/error-cap"

const key = fingerprintOf(normalizeError(new Error("boom")))
```

***

### fromLocaleMaps()

```ts
function fromLocaleMaps(maps): MessageCatalog;
```

Turns `{ en: { id: text }, fr: { id: text } }` (the layout most i18n tools use) into a [MessageCatalog](#messagecatalog).
The id `__proto__` is skipped.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `maps` | `Readonly`\<`Record`\<`string`, `Readonly`\<`Record`\<`string`, `string`\>\>\>\> | Message text by locale, then by message id. |

#### Returns

[`MessageCatalog`](#messagecatalog)

A catalog keyed by message id, then by locale, ready for [createMessageResolver](#createmessageresolver).

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { fromLocaleMaps } from "@maverickcer/error-cap"

const catalog = fromLocaleMaps({
  en: { "orders.not_found": "We could not find that order." },
  fr: { "orders.not_found": "Nous n'avons pas trouvé cette commande." },
})
catalog["orders.not_found"]?.["fr"] // "Nous n'avons pas trouvé cette commande."
```

***

### fromProblemDetails()

```ts
function fromProblemDetails(body, sources?): NormalizedError;
```

Turns a received problem body back into an error. The body is untrusted: all published text comes from the local
definition that matches `code`; `detail`, `title` and every extension are never copied into `public`. A parameter is
kept only when the definition declares it and the value fits.
An unmatched or missing code gives `CORE.UNKNOWN`, with the remote code in `diagnostics.originalCode` when it matches
the code grammar. `retryable` is read when it is a boolean, `retryAfterSeconds` when it is a safe integer up to one
year. Field problems keep identifier path segments (any other shows as `?`) and a listed code.

#### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `body` | `unknown` | `undefined` | A parsed response body. |
| `sources` | readonly [`DefinitionSource`](#definitionsource)[] | `[]` | The definitions or catalogs that may match the body's code. The `CORE` definitions always do. |

#### Returns

[`NormalizedError`](#normalizederror)

A built error. It never throws.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { fromProblemDetails } from "@maverickcer/error-cap"

const error = fromProblemDetails({ code: "CORE.TIMEOUT", status: 504 })
error.identity.code // "CORE.TIMEOUT"
```

***

### guard()

#### Call Signature

```ts
function guard<T>(work, options?): Promise<Result<T>>;
```

The small guarded call: runs `work` and returns `[data, error]`. A throw or rejection gives `CORE.UNKNOWN` (or the
`definition` you name) with the thrown value's type and `code` only; a fired signal gives `CORE.CANCELLED`; a passed
timeout gives `CORE.TIMEOUT`. It never throws and the promise never rejects. Work that returns no promise, with no
`signal` and no `timeoutMs`, stays synchronous. It loads no normalizer, so it is safe for a browser bundle.

##### Type Parameters

| Type Parameter |
| ------ |
| `T` |

##### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `work` | (`context`) => `PromiseLike`\<`T`\> | The function to run. It receives a `signal` that fires on cancellation or timeout. |
| `options?` | [`GuardOptions`](#guardoptions) | The options of `fail`, a `signal`, `timeoutMs` and `definition`. |

##### Returns

`Promise`\<[`Result`](#result)\<`T`\>\>

The result pair, or a promise of it when `work` is async or a signal or time limit is given.

##### Remarks

Runtimes: any runtime with ES2020. `setTimeout` is read only when `timeoutMs` is set.

##### Example

```ts
import { guard } from "@maverickcer/error-cap/result"

const [value, error] = await guard(async ({ signal }) => fetchValue(signal), { timeoutMs: 5000 })
```

#### Call Signature

```ts
function guard<T>(work, options?): Result<T>;
```

The small guarded call: runs `work` and returns `[data, error]`. A throw or rejection gives `CORE.UNKNOWN` (or the
`definition` you name) with the thrown value's type and `code` only; a fired signal gives `CORE.CANCELLED`; a passed
timeout gives `CORE.TIMEOUT`. It never throws and the promise never rejects. Work that returns no promise, with no
`signal` and no `timeoutMs`, stays synchronous. It loads no normalizer, so it is safe for a browser bundle.

##### Type Parameters

| Type Parameter |
| ------ |
| `T` |

##### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `work` | () => `T` *extends* `PromiseLike`\<`unknown`\> ? `never` : `T` | The function to run. It receives a `signal` that fires on cancellation or timeout. |
| `options?` | [`FailOptions`](#failoptions) & \{ `definition?`: [`ErrorDefinition`](#errordefinition)\<`string`, `string`\>; \} | The options of `fail`, a `signal`, `timeoutMs` and `definition`. |

##### Returns

[`Result`](#result)\<`T`\>

The result pair, or a promise of it when `work` is async or a signal or time limit is given.

##### Remarks

Runtimes: any runtime with ES2020. `setTimeout` is read only when `timeoutMs` is set.

##### Example

```ts
import { guard } from "@maverickcer/error-cap/result"

const [value, error] = await guard(async ({ signal }) => fetchValue(signal), { timeoutMs: 5000 })
```

#### Call Signature

```ts
function guard<T>(work, options?): Promise<Result<T>>;
```

The small guarded call: runs `work` and returns `[data, error]`. A throw or rejection gives `CORE.UNKNOWN` (or the
`definition` you name) with the thrown value's type and `code` only; a fired signal gives `CORE.CANCELLED`; a passed
timeout gives `CORE.TIMEOUT`. It never throws and the promise never rejects. Work that returns no promise, with no
`signal` and no `timeoutMs`, stays synchronous. It loads no normalizer, so it is safe for a browser bundle.

##### Type Parameters

| Type Parameter |
| ------ |
| `T` |

##### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `work` | (`context`) => `T` \| `PromiseLike`\<`T`\> | The function to run. It receives a `signal` that fires on cancellation or timeout. |
| `options?` | [`GuardOptions`](#guardoptions) | The options of `fail`, a `signal`, `timeoutMs` and `definition`. |

##### Returns

`Promise`\<[`Result`](#result)\<`T`\>\>

The result pair, or a promise of it when `work` is async or a signal or time limit is given.

##### Remarks

Runtimes: any runtime with ES2020. `setTimeout` is read only when `timeoutMs` is set.

##### Example

```ts
import { guard } from "@maverickcer/error-cap/result"

const [value, error] = await guard(async ({ signal }) => fetchValue(signal), { timeoutMs: 5000 })
```

***

### hasCode()

```ts
function hasCode(value, definition): value is NormalizedError<string> | CodeCarrier;
```

True when `value` carries the code of `definition`, as `identity.code` or as a plain `code` (its alias counts). It
reads a thrown value, so a `catch` clause needs no cast, and it accepts a class released before the code scheme.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `value` | `unknown` | Anything. |
| `definition` | [`ErrorDefinition`](#errordefinition) | The definition to compare. |

#### Returns

value is NormalizedError\<string\> \| CodeCarrier

True for a match. It never throws.

#### Remarks

Runtimes: any runtime with ES2020, no Node or DOM APIs.

#### Example

```ts
try {
  run()
} catch (thrown) {
  if (hasCode(thrown, notReady)) return
}
```

***

### internalDefect()

```ts
function internalDefect(thrown?, options?): readonly [undefined, NormalizedError<"CORE.INTERNAL_DEFECT">];
```

The failure pair for a defect in a package itself: a state its own code rules out.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `thrown?` | `unknown` | What was caught, if anything. It becomes the cause. |
| `options?` | [`FailOptions`](#failoptions) | - |

#### Returns

readonly \[`undefined`, [`NormalizedError`](#normalizederror)\<`"CORE.INTERNAL_DEFECT"`\>\]

A frozen `[undefined, error]` with the code `CORE.INTERNAL_DEFECT`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { internalDefect } from "@maverickcer/error-cap"

const [, error] = internalDefect()
```

***

### invalidInput()

```ts
function invalidInput(
   parameter, 
   expected, 
   options?
): readonly [undefined, NormalizedError<"CORE.INVALID_INPUT">];
```

The failure pair for a call that got input it cannot use: `CORE.INVALID_INPUT`, with the parameter name and what
was expected in the server-side metadata and the fix.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `parameter` | `string` | The name of the parameter that was wrong, for example `"options.signal"`. |
| `expected` | `string` | What it should have been, for example `"an AbortSignal"`. |
| `options?` | [`FailOptions`](#failoptions) | The same options as [fail](#fail). |

#### Returns

readonly \[`undefined`, [`NormalizedError`](#normalizederror)\<`"CORE.INVALID_INPUT"`\>\]

A frozen `[undefined, error]` with the code `CORE.INVALID_INPUT`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { invalidInput } from "@maverickcer/error-cap"

const [, error] = invalidInput("limit", "a positive integer")
```

***

### isAnyError()

```ts
function isAnyError<D>(error, definitions): error is NormalizedError<D["identity"]["code"]>;
```

True when the error carries the identity of any of `definitions`. Narrows the error's code.

#### Type Parameters

| Type Parameter |
| ------ |
| `D` *extends* [`ErrorDefinition`](#errordefinition)\<`string`, `string`\> |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `error` | [`NormalizedError`](#normalizederror)\<`string`\> \| `undefined` | The error from a result, or undefined. |
| `definitions` | readonly `D`[] | The definitions to compare, each by code and version. |

#### Returns

`error is NormalizedError<D["identity"]["code"]>`

True when one matches, false for undefined or no match.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
if (isAnyError(error, [notFound, gone])) return null
```

***

### isBuiltError()

```ts
function isBuiltError(value): value is NormalizedError<string>;
```

True only for an error this library built.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `value` | `unknown` |

#### Returns

`value is NormalizedError<string>`

***

### isErr()

```ts
function isErr<T, E>(result): result is readonly [undefined, E];
```

Tells whether a result is a failure.

#### Type Parameters

| Type Parameter |
| ------ |
| `T` |
| `E` |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `result` | [`Result`](#result)\<`T`, `E`\> | A `Result`. |

#### Returns

`result is readonly [undefined, E]`

True when the error half is set. False for anything that is not a pair.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { internalDefect, isErr } from "@maverickcer/error-cap"

isErr(internalDefect()) // true
```

***

### isError()

```ts
function isError<D>(error, definition): error is NormalizedError<D["identity"]["code"]>;
```

True when `error` carries the identity of `definition`. Narrows the error's code.

#### Type Parameters

| Type Parameter |
| ------ |
| `D` *extends* [`ErrorDefinition`](#errordefinition)\<`string`, `string`\> |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `error` | [`NormalizedError`](#normalizederror)\<`string`\> \| `undefined` | The error from a result, or undefined. |
| `definition` | `D` | The definition to compare. Code and version must both match. |

#### Returns

`error is NormalizedError<D["identity"]["code"]>`

True for a match, false for undefined or another identity.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
const [order, error] = await tryCatch(() => loadOrder(id), { definitions: [notFound] })
if (isError(error, notFound)) return null
```

***

### isErrorCode()

```ts
function isErrorCode(code, namespaces?): code is `${string}.${string}`;
```

Tells whether `code` is a well-formed error code, `NAMESPACE.CODE`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `code` | `unknown` | Anything. |
| `namespaces?` | readonly `string`[] | When given, the namespace must be one of these. |

#### Returns

`` code is `${string}.${string}` ``

True for a well-formed code. It does not say that a definition exists.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { isErrorCode } from "@maverickcer/error-cap"

isErrorCode("APP.MISSING") // true
```

#### Default Value

```ts
namespaces undefined, so any namespace is accepted.
```

***

### isErrorDefinition()

```ts
function isErrorDefinition(value): value is ErrorDefinition<string, string>;
```

True for a definition made by `defineError` in any copy of this package: the mark and the shape every definition
has. A plain object or a spread copy has no mark.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `value` | `unknown` |

#### Returns

`value is ErrorDefinition<string, string>`

***

### isNormalizedError()

```ts
function isNormalizedError(value): value is NormalizedError<string>;
```

True for something with the identity, public block and causes every normalized error has. A shape test, not a
trust test. It reads own data properties only, so no getter runs.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `value` | `unknown` |

#### Returns

`value is NormalizedError<string>`

***

### isOk()

```ts
function isOk<T, E>(result): result is readonly [T, undefined];
```

Tells whether a result is a success.

#### Type Parameters

| Type Parameter |
| ------ |
| `T` |
| `E` |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `result` | [`Result`](#result)\<`T`, `E`\> | A `Result`. |

#### Returns

`result is readonly [T, undefined]`

True when the error half is `undefined`. False for anything that is not a pair.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { isOk, ok } from "@maverickcer/error-cap"

isOk(ok(1)) // true
```

***

### logLevelOf()

```ts
function logLevelOf(error): ErrorLevel;
```

The LogTape method to call: `logger[logLevelOf(error)](message, toLogProperties(error))`. A transport can filter on
it, for example to email on `fatal`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `error` | [`NormalizedError`](#normalizederror) | A normalized error. |

#### Returns

[`ErrorLevel`](#errorlevel)

The error's level, from `trace` to `fatal`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
logger[logLevelOf(error)]("Request failed", toLogProperties(error))
```

***

### match()

```ts
function match<R, A, B>(result, handlers): Result<A | B, NormalizedError<"CORE.INVALID_INPUT" | "CORE.CALLBACK_FAILED">>;
```

Runs `ok` or `err` for a result.

#### Type Parameters

| Type Parameter |
| ------ |
| `R` *extends* [`Result`](#result)\<`unknown`, [`NormalizedError`](#normalizederror)\<`string`\>\> |
| `A` |
| `B` |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `result` | `R` | A result pair. |
| `handlers` | \{ `err`: (`error`) => `B`; `ok`: (`data`) => `A`; \} | What to run for each half. A handler that throws gives `CORE.CALLBACK_FAILED`. |
| `handlers.err` | (`error`) => `B` | - |
| `handlers.ok` | (`data`) => `A` | - |

#### Returns

[`Result`](#result)\<`A` \| `B`, [`NormalizedError`](#normalizederror)\<`"CORE.INVALID_INPUT"` \| `"CORE.CALLBACK_FAILED"`\>\>

A success pair of what the handler returned. A thing that is not a pair gives `CORE.INVALID_INPUT`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { match, ok } from "@maverickcer/error-cap"

const [text] = match(ok(2), { ok: (n) => `n=${n}`, err: () => "failed" })
```

***

### matchLocale()

```ts
function matchLocale(
   requested, 
   supported, 
   options
): {
  locale: string;
  via: LocaleMatch;
};
```

Picks the locale to use: for each requested tag in order, the tag itself, its explicit fallbacks, then the tag with
trailing subtags removed (RFC 4647 lookup); otherwise the default. `supported` keeps its original spelling.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `requested` | readonly `string`[] | Preferred tags, best first, for example from [parseAcceptLanguage](#parseacceptlanguage). Invalid tags are skipped. |
| `supported` | readonly `string`[] | The locales you have text for. The returned locale uses this spelling. |
| `options` | [`MatchOptions`](#matchoptions) | The default locale and optional explicit fallbacks. |

#### Returns

The chosen locale and how it was chosen.

##### locale

```ts
locale: string;
```

The chosen locale, spelled as in `supported`, or the default locale.

##### via

```ts
via: LocaleMatch;
```

How the locale was chosen.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
matchLocale(["fr-ca", "en"], ["en", "fr"], { defaultLocale: "en" })
// { locale: "fr", via: "language" }
```

***

### mergeCatalogs()

```ts
function mergeCatalogs(...catalogs): MessageCatalog;
```

Merges catalogs; later ones win per id and locale. The id `__proto__` is skipped.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| ...`catalogs` | readonly `Readonly`\<`Record`\<`string`, `Readonly`\<`Record`\<`string`, `string`\>\>\>\>[] | The catalogs to merge, in order. |

#### Returns

[`MessageCatalog`](#messagecatalog)

A new catalog. The inputs are not changed.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
const all = mergeCatalogs(baseCatalog, { "orders.not_found": { en: "No such order." } })
```

***

### mergeReports()

```ts
function mergeReports(name, ...reports): ErrorReport;
```

Combines the reports of several packages into one list for an app. Identical entries, such as the CORE errors every
package carries, are kept once. A code and version declared differently, or a message id used by two codes, throws.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | `string` | The package name written into the merged report. |
| ...`reports` | readonly [`ErrorReport`](#errorreport)[] | The reports to combine. |

#### Returns

[`ErrorReport`](#errorreport)

A frozen report sorted by code and version, with no version field.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError on a conflict.

#### Example

```ts
import { createErrorReport, mergeReports } from "@maverickcer/error-cap"

const orders = createErrorReport({ package: "orders", sources: [] })
const billing = createErrorReport({ package: "billing", sources: [] })
const all = mergeReports("my-app", orders, billing)
```

***

### normalizeError()

```ts
function normalizeError(input, options?): NormalizedError;
```

Normalizes any thrown value in one call. Never throws for any input; throws `TypeError` only for invalid options.
Prefer `createNormalizer` when you normalize more than once, so options are checked once.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | `unknown` | The value to normalize. |
| `options?` | [`NormalizeOptions`](#normalizeoptions) | Normalizer options. |

#### Returns

[`NormalizedError`](#normalizederror)

The frozen normalized error.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { normalizeError } from "@maverickcer/error-cap"

const error = normalizeError(new Error("boom"))
error.public.message // "An unexpected error occurred."
```

***

### normalizeErrorsBaseUrl()

```ts
function normalizeErrorsBaseUrl(base): Result<string>;
```

Cleans the base URL of your error pages: an absolute `http` or `https` URL with no query, fragment or
credentials. Trailing slashes are dropped.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `base` | `string` | The URL text. |

#### Returns

[`Result`](#result)\<`string`\>

The cleaned URL, or `CORE.INVALID_INPUT` (`CORE.UNSUPPORTED_RUNTIME` without `URL`). The error
never repeats the input.

#### Remarks

Runtimes: any runtime with ES2022 and `URL`.

#### Example

```ts
import { normalizeErrorsBaseUrl } from "@maverickcer/error-cap"

declare const errorPages: string // the address of your error pages

const [base] = normalizeErrorsBaseUrl(errorPages)
```

***

### ok()

```ts
function ok<T>(data): readonly [T, undefined];
```

Builds a success pair.

#### Type Parameters

| Type Parameter |
| ------ |
| `T` |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `data` | `T` | The success value. Any value, including `undefined`; it is neither copied nor read. |

#### Returns

readonly \[`T`, `undefined`\]

A frozen `[data, undefined]`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { ok } from "@maverickcer/error-cap"

const [data] = ok(42)
```

***

### parseAcceptLanguage()

```ts
function parseAcceptLanguage(header, maxRanges?): string[];
```

Reads an Accept-Language header into tags, best first (by `q`, then header order). Reads at most 1000 characters and
`maxRanges` ranges, ignores `*`, anything that is not a tag and `q=0`. Never throws.

#### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `header` | `unknown` | `undefined` | The raw header value. Anything that is not a string gives an empty list. |
| `maxRanges` | `number` | `20` | The most ranges to read from the header. |

#### Returns

`string`[]

Lower-case tags, best first. Use them as the `requested` list of [matchLocale](#matchlocale).

#### Default Value

```ts
20
```

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
parseAcceptLanguage("fr-CA, fr;q=0.8, en;q=0.5") // ["fr-ca", "fr", "en"]
```

***

### parseOrigin()

```ts
function parseOrigin(stack, policy?): ErrorOrigin | undefined;
```

Finds the first stack frame outside `node_modules` and the runtime, so you know which of your files threw.
Reads V8, Firefox and Safari stack formats. Pure string work; reads no files.

#### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `stack` | `string` | `undefined` | The stack text, such as `error.stack`. Only the first 200 lines are read, each cut at 2000 characters. |
| `policy` | [`RedactionPolicy`](#redactionpolicy) | `DEFAULT_REDACTION` | Redaction applied to the file and function names. The file is cut at 500 characters, the function at 200. |

#### Returns

[`ErrorOrigin`](#errororigin) \| `undefined`

The frozen origin with `file`, `line`, `column` and, when named, `function`. Undefined when no frame is usable.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { parseOrigin } from "@maverickcer/error-cap"

const origin = parseOrigin(new Error("boom").stack ?? "")
console.log(origin?.file, origin?.line)
```

#### Default Value

```ts
policy The baseline policy, with no custom rules.
```

***

### planErrorReport()

```ts
function planErrorReport(input): {
  files: readonly PlannedFile[];
};
```

Plans every generated document of a package's errors, as data: an index, one page per code, the report as JSON and the problem schema.
It is pure and writes nothing, so a build step or `error-cap report` decides where the files go. The same input
gives the same bytes.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | [`ErrorReportPlanInput`](#errorreportplaninput) | The package name, version, definition sources and an optional base address. |

#### Returns

The files, sorted by path.

##### files

```ts
readonly files: readonly PlannedFile[];
```

The files to write, sorted by path.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws when two sources declare the same code and version.

#### Example

```ts
import { planErrorReport } from "@maverickcer/error-cap"

const { files } = planErrorReport({ package: "orders", sources: [] })
files.map((f) => f.path)
```

***

### rebuildError()

```ts
function rebuildError(value, sources?): NormalizedError;
```

Rebuilds an error that was stored or sent as JSON, or a thrown class that carries only a `code`, so a mapper will
publish it. All text comes from the local definition that matches `identity.code` or `code` (an alias works). A
parameter is kept only when the definition declares it and the value fits, field problems keep identifier path
segments and listed codes, and every message and other member is dropped. Anything else gives `CORE.UNKNOWN`, with the code in `diagnostics.originalCode` when it has the shape of one.

#### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `value` | `unknown` | `undefined` | A stored error, an error read from JSON, or a thrown class instance. |
| `sources` | readonly [`DefinitionSource`](#definitionsource)[] | `[]` | The definitions or catalogs that may match. The `CORE` definitions always do. |

#### Returns

[`NormalizedError`](#normalizederror)

A built error. It never throws.

#### Remarks

Runtimes: any runtime with ES2020, no Node or DOM APIs.

#### Example

```ts
import { rebuildError } from "@maverickcer/error-cap/result"

const error = rebuildError({ code: "CORE.TIMEOUT" })
```

***

### renderErrorReportMarkdown()

```ts
function renderErrorReportMarkdown(report): string;
```

Renders a report as one Markdown table, one row per error, for a docs folder. Pipes and newlines in cells are
escaped so the table stays valid.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `report` | [`ErrorReport`](#errorreport) | The report to render. |

#### Returns

`string`

The Markdown text, ending in a newline.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { createErrorReport, renderErrorReportMarkdown } from "@maverickcer/error-cap"

const report = createErrorReport({ package: "orders", sources: [] })
const markdown = renderErrorReportMarkdown(report)
```

***

### renderSnippet()

```ts
function renderSnippet(snippet): string;
```

Joins a snippet into one string for a log line, with the triggering character between `⟦` and `⟧`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `snippet` | [`SourceSnippet`](#sourcesnippet) | A snippet from `extractSnippet` or `diagnostics.snippet`. |

#### Returns

`string`

`before`, then the marked `at`, then `after`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { renderSnippet } from "@maverickcer/error-cap"

renderSnippet({ before: "throw new ", at: "E", after: "rror(x)" })
// "throw new ⟦E⟧rror(x)"
```

***

### reportDrift()

```ts
function reportDrift(committed, generated): readonly string[];
```

Lists the differences between a committed report and a freshly generated one. An empty list means they match. Fail
CI when it is not empty so the committed report never goes stale.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `committed` | [`ErrorReport`](#errorreport) | The report checked into the repository. |
| `generated` | [`ErrorReport`](#errorreport) | The report made from the current definitions. |

#### Returns

readonly `string`[]

Sorted lines such as `added ORDERS.NOT_FOUND@1`, `changed ...` or `removed ...`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { createErrorReport, reportDrift } from "@maverickcer/error-cap"

const committed = createErrorReport({ package: "orders", sources: [] })
const generated = createErrorReport({ package: "orders", sources: [] })
const drift = reportDrift(committed, generated)
```

***

### resolveLimits()

```ts
function resolveLimits(overrides?): ResourceLimits;
```

Merges overrides onto the defaults. Throws TypeError for any value that is not a positive safe integer.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `overrides?` | `Partial`\<[`ResourceLimits`](#resourcelimits)\> | The limits to change; leave a key out or `undefined` to keep its default. |

#### Returns

[`ResourceLimits`](#resourcelimits)

A frozen set of limits; the defaults themselves when `overrides` is undefined.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError for an unknown key.

#### Example

```ts
import { resolveLimits } from "@maverickcer/error-cap"

const limits = resolveLimits({ maxCauseDepth: 10 })
```

***

### serializeError()

```ts
function serializeError(error, options?): SerializedError;
```

Produces the plain JSON form of an error, ready to send between processes. The error is rebuilt field by field,
so nothing outside the contract is serialized. Diagnostics and context pass redaction again. A public block this
library did not make is rebuilt from `definitions`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `error` | [`NormalizedError`](#normalizederror) | The normalized error. |
| `options` | [`SerializeOptions`](#serializeoptions) | Whether to include diagnostics, the limits and the redaction policy. |

#### Returns

[`SerializedError`](#serializederror)

A plain object with no prototypes. It has the public block, and diagnostics only with `diagnostics: true`.

#### Throws

TypeError when `error` is not a valid normalized error.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { normalizeError, serializeError } from "@maverickcer/error-cap"

const plain = serializeError(normalizeError(new Error("boom")))
```

#### Default Value

options `{}`, so diagnostics are left out.

***

### stringifyError()

```ts
function stringifyError(error, options?): string;
```

Serializes an error to a JSON string. It is `serializeError` followed by `JSON.stringify`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `error` | [`NormalizedError`](#normalizederror) | The normalized error. |
| `options` | [`SerializeOptions`](#serializeoptions) | Whether to include diagnostics, the limits and the redaction policy. |

#### Returns

`string`

The JSON text.

#### Throws

TypeError when `error` is not a valid normalized error.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { normalizeError, stringifyError } from "@maverickcer/error-cap"

const text = stringifyError(normalizeError(new Error("boom")))
```

#### Default Value

options `{}`, so diagnostics are left out.

***

### toClientError()

```ts
function toClientError(given, options?): ClientError;
```

The one public shape for a client. Real messages and stacks stay on the server in `diagnostics`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `given` | [`NormalizedError`](#normalizederror) | An error this library built, from [tryCatch](#trycatch), [fail](#fail) or [createNormalizer](#createnormalizer). Anything else, such as an error read back from JSON, is published as `CORE.UNKNOWN`. Rebuild it first with `normalizer.normalize(value)`. |
| `options` | [`ClientErrorOptions`](#clienterroroptions) | A resolver and the reader's locales or Accept-Language header. Omit it to send the default text. |

#### Returns

[`ClientError`](#clienterror)

A frozen [ClientError](#clienterror). It never throws.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { toClientError } from "@maverickcer/error-cap"

const body = toClientError(error, { resolver, acceptLanguage: request.headers.get("accept-language") ?? "" })
```

***

### toLogProperties()

```ts
function toLogProperties(given, options?): Readonly<Record<string, JsonValue>>;
```

Plain, flat properties describing an error for a structured logger such as LogTape. error-cap itself never logs.
Diagnostics such as the stack are included, so send the result only to your own log sink, never to a client.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `given` | [`NormalizedError`](#normalizederror) | A normalized error. One this library did not build is redacted and bounded again first. |
| `options` | \{ `redaction?`: [`RedactionPolicy`](#redactionpolicy); \} | `redaction` is the policy for that second pass. |
| `options.redaction?` | [`RedactionPolicy`](#redactionpolicy) | - |

#### Returns

`Readonly`\<`Record`\<`string`, [`JsonValue`](#jsonvalue)\>\>

A frozen object of JSON values: code, level, fingerprint, retry flag, the diagnostics, the `metadata`, and
  `causes` and `problems` (the aggregate) as lists of `{ code, message, path?, thrownType?, originalCode? }`, at
  most 50 each. `causeCount` and `aggregateCount` count what the error holds, not what was cut at a size limit:
  `truncated` names each kind of cut, and `error.truncated` gives the number left out where it was counted.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
logger.error("Request failed", { ...toLogProperties(error) })
```

***

### toOtelAttributes()

```ts
function toOtelAttributes(error, options?): Readonly<Record<string, string>>;
```

The OpenTelemetry attributes of an error: `error.type` is the code. With `exception`, also `exception.type`,
`exception.message` and `exception.stacktrace`, each only when the error holds it. error-cap sends nothing itself:
pass the result to your own span or log record. A value that is not a built error gives `CORE.UNKNOWN`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `error` | [`NormalizedError`](#normalizederror) | A built error. |
| `options` | \{ `exception?`: `boolean`; \} | `exception: true` adds the `exception.*` attributes. |
| `options.exception?` | `boolean` | - |

#### Returns

`Readonly`\<`Record`\<`string`, `string`\>\>

A frozen record of strings.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { normalizeError, toOtelAttributes } from "@maverickcer/error-cap"

toOtelAttributes(normalizeError(new Error("x"))) // { "error.type": "CORE.UNKNOWN" }
```

***

### tryCatch()

#### Call Signature

```ts
function tryCatch<T, O>(work, options?): Promise<Result<T, TypedError<O>>>;
```

Runs `work` and returns `[data, error]`, catching every failure and returning a normalized, redacted, identified
error instead of an unknown one. Never throws and the promise never rejects.

A promise or thenable, or a function returning one, gives a promise. A synchronous function gives the result itself,
unless `signal` or `timeoutMs` is set. A function receives `{ signal }`, which fires on the caller's abort or the
timeout. A thrown value goes through [createNormalizer](#createnormalizer) with your `definitions` and `parsers`, so the error
has a code, a message id and troubleshooting. error-cap does not log; pass the error to your logger.

Limit: work a function starts and does not await cannot be caught.

This overload takes a promise or thenable.

##### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| `T` | - |
| `O` *extends* [`TryCatchOptions`](#trycatchoptions) | `Record`\<`never`, `never`\> |

##### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `work` | `PromiseLike`\<`T`\> | The promise or thenable to wait for. |
| `options?` | `O` | Definitions, parsers, redaction, `signal`, `timeoutMs` and `serialize`. |

##### Returns

`Promise`\<[`Result`](#result)\<`T`, [`TypedError`](#typederror)\<`O`\>\>\>

A promise of `[data, undefined]` or `[undefined, error]`. It never rejects.

##### Remarks

Runtimes: any runtime with ES2022; `timeoutMs` needs `setTimeout`, and without it the result is a
`CORE.UNSUPPORTED_RUNTIME` error.

##### Example

```ts
import { tryCatch } from "@maverickcer/error-cap"

const ordersUrl = "/api/orders/7"
const [data, error] = await tryCatch(fetch(ordersUrl).then((r) => r.json()))
if (error) console.log(error.identity.code)
```

#### Call Signature

```ts
function tryCatch<T, O>(work, options?): Result<T, TypedError<O>>;
```

Runs a synchronous function and returns the result itself, not a promise. `signal` and `timeoutMs` are not accepted
here, because a synchronous call cannot be interrupted.

##### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| `T` | - |
| `O` *extends* `Omit`\<[`TryCatchOptions`](#trycatchoptions), `"signal"` \| `"timeoutMs"`\> | `Record`\<`never`, `never`\> |

##### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `work` | (`context`) => `T` *extends* `PromiseLike`\<`unknown`\> ? `never` : `T` | The function to run. It receives `{ signal }`. |
| `options?` | `O` & \{ `signal?`: `undefined`; `timeoutMs?`: `undefined`; \} | Definitions, parsers, redaction and `serialize`. |

##### Returns

[`Result`](#result)\<`T`, [`TypedError`](#typederror)\<`O`\>\>

`[data, undefined]` or `[undefined, error]`. It never throws.

##### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

##### Example

```ts
const [config, error] = tryCatch(() => JSON.parse(text) as { port: number })
if (!error) console.log(config.port)
```

#### Call Signature

```ts
function tryCatch<T, O>(work, options?): Promise<Result<T, TypedError<O>>>;
```

Runs a function that returns a promise and waits for it. The function receives `{ signal }`, which fires on the
caller's abort or the timeout.

##### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| `T` | - |
| `O` *extends* [`TryCatchOptions`](#trycatchoptions) | `Record`\<`never`, `never`\> |

##### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `work` | (`context`) => `PromiseLike`\<`T`\> | The function to run. Pass `signal` on to the work that can stop. |
| `options?` | `O` | Definitions, parsers, redaction, `signal`, `timeoutMs` and `serialize`. |

##### Returns

`Promise`\<[`Result`](#result)\<`T`, [`TypedError`](#typederror)\<`O`\>\>\>

A promise of `[data, undefined]` or `[undefined, error]`. It never rejects.

##### Remarks

Runtimes: any runtime with ES2022; `timeoutMs` needs `setTimeout`, and without it the result is a
`CORE.UNSUPPORTED_RUNTIME` error.

##### Example

```ts
const [order, error] = await tryCatch(() => loadOrder(id), { timeoutMs: 5_000 })
if (error) console.log(error.identity.code)
```

#### Call Signature

```ts
function tryCatch<T, O>(work, options): Promise<Result<Awaited<T>, TypedError<O>>>;
```

Runs a function whose result type is not known to be a promise, when `signal` or `timeoutMs` is set. The result is
always a promise, because the wait may end early.

##### Type Parameters

| Type Parameter |
| ------ |
| `T` |
| `O` *extends* [`TryCatchOptions`](#trycatchoptions) |

##### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `work` | (`context`) => `T` | The function to run. It receives `{ signal }`. |
| `options` | `O` & \| \{ `signal`: [`AbortSignalLike`](#abortsignallike); \} \| \{ `timeoutMs`: `number`; \} | Options that include `signal` or `timeoutMs`, plus definitions, parsers, redaction and `serialize`. |

##### Returns

`Promise`\<[`Result`](#result)\<`Awaited`\<`T`\>, [`TypedError`](#typederror)\<`O`\>\>\>

A promise of `[data, undefined]` or `[undefined, error]`. It never rejects.

##### Remarks

Runtimes: any runtime with ES2022; `timeoutMs` needs `setTimeout`, and without it the result is a
`CORE.UNSUPPORTED_RUNTIME` error.

##### Example

```ts
const [value, error] = await tryCatch(() => readCache(key), { timeoutMs: 200 })
if (error) console.log(error.identity.code)
```

#### Call Signature

```ts
function tryCatch<T, O>(work, options): 
  | Result<Awaited<T>, TypedError<O>>
| Promise<Result<Awaited<T>, TypedError<O>>>;
```

Runs a synchronous function with options that may or may not hold a `signal` or `timeoutMs`, so the result may
or may not be a promise. Await it.

##### Type Parameters

| Type Parameter |
| ------ |
| `T` |
| `O` *extends* [`TryCatchOptions`](#trycatchoptions) |

##### Parameters

| Parameter | Type |
| ------ | ------ |
| `work` | (`context`) => `T` |
| `options` | `O` |

##### Returns

  \| [`Result`](#result)\<`Awaited`\<`T`\>, [`TypedError`](#typederror)\<`O`\>\>
  \| `Promise`\<[`Result`](#result)\<`Awaited`\<`T`\>, [`TypedError`](#typederror)\<`O`\>\>\>

***

### unwrapOr()

```ts
function unwrapOr<T, E, F>(result, fallback): T | F;
```

The data of a success, or `fallback` for a failure.

#### Type Parameters

| Type Parameter |
| ------ |
| `T` |
| `E` |
| `F` |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `result` | [`Result`](#result)\<`T`, `E`\> | A `Result`. |
| `fallback` | `F` | What to give when there is no data. |

#### Returns

`T` \| `F`

The data or the fallback.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { internalDefect, unwrapOr } from "@maverickcer/error-cap"

unwrapOr(internalDefect(), 0) // 0
```

***

### verifyCatalog()

```ts
function verifyCatalog(options): {
  ok: boolean;
  problems: readonly CatalogProblem[];
};
```

Checks that every error a package declares can be shown in every supported language: text exists for each message
id and troubleshooting id, placeholders are declared parameters, and ids are not shared by two errors. Returns the
problems; an empty list means complete. Run it in the package's tests.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`VerifyCatalogOptions`](#verifycatalogoptions) | The definitions, the messages to check, the default locale and the extra locales to require. |

#### Returns

`ok` is true when `problems` is empty.

##### ok

```ts
readonly ok: boolean;
```

True when no problem was found.

##### problems

```ts
readonly problems: readonly CatalogProblem[];
```

Every problem found; empty when `ok` is true.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `defaultLocale` is not a language tag.

#### Example

```ts
import { defineError, verifyCatalog } from "@maverickcer/error-cap"

const orderMissing = defineError({
 namespace: "ORDERS",
 code: "NOT_FOUND",
 category: "not-found",
 publicMessage: "We could not find that order.",
})
const { ok, problems } = verifyCatalog({
  definitions: [orderMissing],
  messages: { "orders.not_found": { en: "We could not find that order." } },
  defaultLocale: "en",
})
```

***

### withSnippet()

```ts
function withSnippet(
   error, 
   source, 
   policy?
): NormalizedError;
```

Adds the source snippet for the error's origin. Read the file yourself and pass its text; this function reads no files.

#### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `error` | [`NormalizedError`](#normalizederror) | `undefined` | The normalized error. It needs `diagnostics.origin`. |
| `source` | `string` | `undefined` | The text of `origin.file`. |
| `policy` | [`RedactionPolicy`](#redactionpolicy) | `DEFAULT_REDACTION` | Redaction applied to the snippet text. |

#### Returns

[`NormalizedError`](#normalizederror)

A frozen copy with `diagnostics.snippet` set. The same `error` when it has no origin or the origin lies outside `source`.

#### Remarks

Runtimes: any runtime with ES2022, no Node or DOM APIs.

#### Example

```ts
import { normalizeError, withSnippet } from "@maverickcer/error-cap"

const error = normalizeError(new Error("boom"))
const withSource = withSnippet(error, "throw new Error('boom')")
console.log(withSource.diagnostics?.snippet)
```

#### Default Value

```ts
policy The baseline policy, with no custom rules.
```
