/**
 * Recognizes Valibot issues (`kind`, `type`, `message`, optional `path`) without importing Valibot.
 * Each field gets its issue type as the problem code, so a client can show the text of `validation.<type>` in the
 * reader's language. Valibot's message and `received` texts, which can echo what the person typed, are kept only with
 * `diagnostics: "full"`.
 *
 * @param options - The parser id and priority.
 * @returns A parser for the `VALIDATION.INVALID_INPUT` identity, to pass to `createNormalizer` in `parsers`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * Every issue in the list must have Valibot's shape, or the parser does not match.
 * @example
 * ```ts
 * import { createNormalizer } from "@maverickcer/error-cap"
 * import { createValibotParser } from "@maverickcer/error-cap/valibot"
 *
 * const normalizer = createNormalizer({ parsers: [createValibotParser()] })
 * const issues = [{ kind: "validation", type: "min_value", message: "too low", requirement: 13, path: [{ key: "age" }] }]
 * console.log(normalizer.normalize({ issues }).identity.code) // "VALIDATION.INVALID_INPUT"
 * ```
 */
export declare function createValibotParser(options?: ValibotParserOptions): ErrorParser<typeof VALIDATION_INVALID_INPUT>;

/** A namespaced extension category, written `owner:name`, for example `acme:billing`. */
declare type CustomCategory = `${string}:${string}`;

/** Something that supplies definitions: one definition, or a catalog or any object with a `definitions` list. */
declare type DefinitionSource = ErrorDefinition | {
    /** The definitions this source supplies. */
    readonly definitions: readonly ErrorDefinition[];
};

/** Marks an error as retired, so callers can move to its replacement. */
declare interface DeprecationInfo {
    /** The package version that deprecated it. */
    readonly since: string;
    /** The code that replaces it. */
    readonly replacedBy?: string;
    /** The code is no longer emitted. */
    readonly retired?: boolean;
}

/** Server-side detail that can hold sensitive text. It is redacted, and it never goes to a client. */
declare interface DiagnosticErrorData {
    /** The real message of the thrown value, redacted. */
    readonly message?: string;
    /** The stack trace, redacted. Absent when stacks are turned off. */
    readonly stack?: string;
    /** The class name or `typeof` of the thrown value, such as `TypeError`. Matches `^[A-Za-z][A-Za-z0-9_.]{0,63}$`. */
    readonly thrownType?: string;
    /** Which parser or adapter recognized the error. */
    readonly source?: string;
    /** The provider that raised the error, such as `stripe`. */
    readonly provider?: string;
    /** The code the source used, before it was mapped to this error. */
    readonly originalCode?: string;
    /** What the developer should do to fix it, in plain words. Server side only. */
    readonly fix?: string;
    /** A page that explains the error. Server side only. */
    readonly docs?: string;
    /** Where in the code the error was raised. */
    readonly origin?: ErrorOrigin;
    /** The source text around the origin. */
    readonly snippet?: SourceSnippet;
    /** Extra named facts from the parser, limited in count and size. */
    readonly metadata?: Readonly<Record<string, JsonValue>>;
}

/** How much a normalizer keeps of what was thrown. */
declare type DiagnosticsMode = "full" | "authored" | "off";

/** The built-in category vocabulary (taxonomy version 1). */
declare type ErrorCategory = "validation" | "authentication" | "authorization" | "payment" | "network" | "database" | "timeout" | "cancellation" | "configuration" | "conflict" | "not-found" | "rate-limit" | "resource-exhausted" | "unavailable" | "integrity" | "serialization" | "runtime" | "unknown";

/** Where and for whom an error happened. The caller supplies it; error-cap never invents ids. */
declare interface ErrorContext {
    /** The product feature. */
    readonly feature?: string;
    /** The package that raised the error. */
    readonly package?: string;
    /** The business domain. */
    readonly domain?: string;
    /** The operation being performed. */
    readonly operation?: string;
    /** The external provider involved. */
    readonly provider?: string;
    /** The id of the request. */
    readonly requestId?: string;
    /** The id that ties related requests together. */
    readonly correlationId?: string;
    /** The distributed trace id. */
    readonly traceId?: string;
    /** The id of the resource the error concerns. */
    readonly resourceId?: string;
    /** When it happened, in ISO 8601, from a clock the caller supplies. A time of day needs `Z` or an offset. */
    readonly timestamp?: string;
}

/**
 * A frozen, validated error declaration made by `defineError`.
 * Parsers return it, and `create` builds throwable errors from it. Objects not made by `defineError` are rejected.
 */
declare interface ErrorDefinition<Ns extends string = string, Code extends string = string> {
    /** The namespace, full code (`NAMESPACE.CODE`) and version. */
    readonly identity: ErrorIdentity<`${Ns}.${Code}`>;
    /** The namespace, such as `PAYMENT`. */
    readonly namespace: Ns;
    /** The code without the namespace, such as `INSUFFICIENT_FUNDS`. */
    readonly shortCode: Code;
    /** What kind of failure this is. */
    readonly category: ErrorCategory | CustomCategory;
    /** Who the text is for. A maintainer error publishes no values. */
    readonly audience: "user" | "maintainer";
    /** The safe default-language message. */
    readonly publicMessage: string;
    /** The i18n key for the message. */
    readonly messageId: string;
    /** What the reader can do. Absent when there is nothing for them to do. */
    readonly troubleshooting?: {
        /** The i18n key for `text`. */
        readonly id: string;
        /** The default-language advice. */
        readonly text: string;
        /** The kind of next step. */
        readonly action: TroubleshootingAction;
    };
    /** A note for translators. */
    readonly context?: string;
    /** A template for `diagnostics.message`. Diagnostics only. */
    readonly developerMessage?: string;
    /** What a developer does to fix this error. Diagnostics only. */
    readonly developerFix?: string;
    /** A page title for the error report. */
    readonly title?: string;
    /** A one-paragraph summary for the error report. */
    readonly summary?: string;
    /** The first package version that emits this error. */
    readonly since?: string;
    /** The status the owner suggests; applied only through `httpStatusFrom`. */
    readonly httpStatus?: number;
    /** A page that explains the error. */
    readonly docs?: string;
    /** An older code this error is also known by. */
    readonly alias?: string;
    /** How serious it is for the people running the system. */
    readonly level: ErrorLevel;
    /** Dashboard groups, de-duplicated. */
    readonly groups: readonly string[];
    /** Where the error shows up for the package's users. */
    readonly surfaces: readonly ("thrown" | "returned" | "experienced")[];
    /** The parameters this error may carry publicly, by name. */
    readonly parameters: Readonly<Record<string, ParameterSpec>>;
    /** Default retry advice. */
    readonly retry: RetryMetadata;
    /** Deprecation notice, when the definition is deprecated. */
    readonly deprecated?: DeprecationInfo;
    /** Who owns the definition. */
    readonly owner?: string;
    /** When set, only these diagnostic metadata keys are kept. */
    readonly diagnosticMetadataKeys?: readonly string[];
    /** Builds a throwable `Error` that carries this identity as own data properties. */
    create(init?: ErrorInit): Error;
}

/** The stable identity of an error: who owns it, its full code and the version of its meaning. */
declare interface ErrorIdentity<C extends string = string> {
    /** Upper-case owner segment, for example `PAYMENT`. */
    readonly namespace: string;
    /** Full stable code, `NAMESPACE.CODE`, for example `PAYMENT.INSUFFICIENT_FUNDS`. */
    readonly code: C;
    /** Increase when the meaning of the code changes. Starts at 1. */
    readonly version: number;
}

/**
 * Per-occurrence data for `ErrorDefinition.create`.
 * Every field is optional and is attached to the thrown error as an own data property.
 */
declare interface ErrorInit {
    /**
     * The underlying error, set as the standard `cause`.
     * @defaultValue No cause.
     */
    readonly cause?: unknown;
    /**
     * Values for the parameters the definition declares. A value is filled into the message once and never read for
     * placeholders or escapes.
     * @defaultValue None.
     */
    readonly parameters?: Readonly<Record<string, unknown>>;
    /**
     * The failing fields. A path segment that is not an identifier or an array index is published as `"?"`, and a code
     * outside `PROBLEM_CODES` as `"invalid"`.
     * @defaultValue None.
     */
    readonly fields?: readonly PublicFieldProblem[];
    /**
     * Extra facts about this occurrence, kept in `diagnostics.metadata`. They never reach a client.
     * @defaultValue None.
     */
    readonly details?: Readonly<Record<string, unknown>>;
    /**
     * Extra diagnostic facts about this occurrence. They never reach a client.
     * @defaultValue None.
     */
    readonly metadata?: Readonly<Record<string, unknown>>;
    /**
     * A developer instruction specific to this occurrence; replaces the definition's `developerFix` in diagnostics.
     * @defaultValue None.
     */
    readonly fix?: string;
    /**
     * Retry advice for this occurrence; replaces the definition's.
     * @defaultValue The definition's `retry`.
     */
    readonly retry?: RetryMetadata;
    /**
     * Sibling failures, such as every wrong entry of a configuration, kept as the error's aggregate. Pass errors this
     * library built.
     * @defaultValue None.
     */
    readonly aggregate?: readonly NormalizedError[];
}

/** Severity, named exactly like LogTape's levels so `logger[error.level](...)` works and a transport can filter on it. */
declare type ErrorLevel = "trace" | "debug" | "info" | "warning" | "error" | "fatal";

/** Where in the code the error was raised, from the first stack frame outside `node_modules` and runtime internals. */
declare interface ErrorOrigin {
    /** The file path or URL from the stack frame. */
    readonly file: string;
    /** The line, counting from 1. */
    readonly line: number;
    /** The column, counting from 1. */
    readonly column: number;
    /** The function name, when the frame had one. */
    readonly function?: string;
}

/**
 * Recognizes one kind of thrown value and maps it to a definition.
 * Register parsers with `createParserRegistry` or the `parsers` option of `createNormalizer`.
 * A parser that throws or returns invalid output is skipped, and the next one runs.
 */
declare interface ErrorParser<D extends ErrorDefinition = ErrorDefinition> {
    /** The contract version. */
    readonly contract: 1;
    /** The definitions this parser can return. Lets `tryCatch` type its errors. */
    readonly produces?: readonly D[];
    /** Stable identifier, unique within a registry. */
    readonly id: string;
    /** Higher runs first. Ties break by id in code-unit order. */
    readonly priority: number;
    /** Returns true when this parser should try to read the value. Keep it cheap and side-effect free. */
    match(input: unknown, context: ParserContext): boolean;
    /** Returns the result for a matched value, or undefined to let the next parser try. */
    parse(input: unknown, context: ParserContext): ParserResult | undefined;
}

/** True for a string that is a valid i18n message id: printable text of 1 to 500 characters with no control characters or outer whitespace. */
export declare const isMessageId: (value: unknown) => value is string;

/** A JSON-safe value. */
declare type JsonValue = null | boolean | number | string | readonly JsonValue[] | {
    readonly [key: string]: JsonValue;
};

/** Text by message id, then by locale: `{ "payment.insufficient_funds": { en: "...", fr: "..." } }`. */
declare type MessageCatalog = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** Any thrown value in one predictable shape, with public and diagnostic data kept apart. */
declare interface NormalizedError<C extends string = string> {
    /** The serialized format version. Only version 1 can be read. */
    readonly schemaVersion: number;
    /** Who owns the error and its stable code. */
    readonly identity: ErrorIdentity<C>;
    /** The kind of failure, from the built-in or a custom vocabulary. */
    readonly category: ErrorCategory | CustomCategory;
    /** How serious the error is. Use it to filter dashboards and pick a log level. */
    readonly level: ErrorLevel;
    /** Named groups, `package` or `package:feature`, from the definition and from the consumer. Free for dashboards to filter on. */
    readonly groups: readonly string[];
    /** Data safe to send to a client. */
    readonly public: PublicErrorData;
    /** Server-side data. Absent when diagnostics are off or the value was deserialized without them. */
    readonly diagnostics?: DiagnosticErrorData;
    /** Advice about retrying. */
    readonly retry: RetryMetadata;
    /** Set when the definition is retired. */
    readonly deprecated?: DeprecationInfo;
    /** Request and feature ids the caller attached. */
    readonly context?: ErrorContext;
    /** Ordinary causal chain, nearest cause first. */
    readonly causes: readonly NormalizedError[];
    /** Aggregate children. These are siblings of a failed group, not causes. */
    readonly aggregate?: {
        /** The sibling errors of the failed group. */
        readonly errors: readonly NormalizedError[];
    };
    /** What was dropped to stay within the limits. */
    readonly truncated?: readonly TruncationRecord[];
}

/** Observation callbacks for a normalizer. Each is optional, and a throw inside one is ignored. */
declare interface NormalizeHooks {
    /** Called once with the finished root error. A throw is ignored. */
    readonly onNormalized?: (error: NormalizedError) => void;
    /** Called when a parser throws or returns invalid output. A throw is ignored. */
    readonly onParserFailure?: (info: {
        readonly parserId: string;
    }) => void;
}

/**
 * Options for `createNormalizer` and `normalizeError`.
 * Every option is optional. Invalid values throw `TypeError` when the normalizer is created.
 */
declare interface NormalizeOptions {
    /**
     * Overrides for the resource limits. Each value must be a positive safe integer.
     * @defaultValue The package default limits.
     */
    readonly limits?: Partial<ResourceLimits>;
    /**
     * Extra redaction on top of the mandatory baseline.
     * @defaultValue The default redaction policy.
     */
    readonly redaction?: RedactionPolicy;
    /**
     * Definitions to register besides the built-in `CORE` ones: single definitions or catalogs.
     * @defaultValue Only the `CORE` definitions.
     */
    readonly definitions?: readonly DefinitionSource[];
    /**
     * The parsers to run, as a shared registry or a list.
     * @defaultValue No parsers; built-in recognition and the unknown fallback still apply.
     */
    readonly parsers?: ParserRegistry | readonly ErrorParser[];
    /**
     * Use only the parser with this id. A call can override it. Throws `TypeError` at normalize time when no parser has this id.
     * @defaultValue All registered parsers run in priority order.
     */
    readonly parser?: string;
    /**
     * Trusted, explicitly supplied context for the root error. Nothing is generated.
     * @defaultValue No context.
     */
    readonly context?: ErrorContext;
    /**
     * Extra dashboard groups for every error this normalizer makes, or a function of the definition. Format `package` or `package:feature`.
     * @defaultValue No extra groups.
     */
    readonly groups?: readonly string[] | ((definition: ErrorDefinition) => readonly string[]);
    /**
     * Keep stack traces in diagnostics. Diagnostics never reach public serialization. With "authored" the stack holds
     * frame lines only, never a message line.
     * @defaultValue true
     */
    readonly includeStack?: boolean;
    /**
     * How much the diagnostics block holds.
     * "authored": only text your definitions and calls wrote, plus the thrown type, the code (only when it matches
     * `^[A-Za-z0-9_.:-]{1,64}$`), stack frame lines and the origin; no thrown message.
     * "full": the thrown message and values too, redacted on a best-effort basis.
     * "off": no diagnostics block.
     * @defaultValue "authored"
     */
    readonly diagnostics?: DiagnosticsMode;
    /**
     * Callbacks for observing normalization. They cannot change the result.
     * @defaultValue No hooks.
     */
    readonly hooks?: NormalizeHooks;
}

/**
 * Normalizes Valibot issues, for example `result.issues` from `safeParse`.
 *
 * @param issues - The Valibot issue list.
 * @param options - Normalizer options. When `parsers` is not set, the Valibot parser is used.
 * @returns The normalized error with the issues as public fields.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeValibotIssues } from "@maverickcer/error-cap/valibot"
 *
 * const issues = [{ kind: "validation", type: "min_value", message: "too low", requirement: 13, path: [{ key: "age" }] }]
 * const error = normalizeValibotIssues(issues)
 * console.log(error.identity.code) // "VALIDATION.INVALID_INPUT"
 * ```
 */
export declare function normalizeValibotIssues(issues: readonly unknown[], options?: NormalizeOptions): NormalizedError;

/**
 * What a definition declares for one public parameter. A value that does not fit is left out of the public data; it is
 * never published as another type.
 */
declare type ParameterSpec = {
    /** `true` or `false`. */
    readonly type: "boolean";
} | {
    /** A whole number (`integer`) or a finite number (`number`). */
    readonly type: "integer" | "number";
    /**
     * The smallest value published.
     * @defaultValue Above -1e12.
     */
    readonly min?: number;
    /**
     * The largest value published.
     * @defaultValue Below 1e12.
     */
    readonly max?: number;
} | {
    /** An ISO 8601 date, or a date and time with `Z` or an offset. */
    readonly type: "date";
} | {
    /** One of the listed texts. */
    readonly type: "enum";
    /** The texts that may be published. */
    readonly values: readonly string[];
} | {
    /** Free text, published as given with control characters removed. */
    readonly type: "text";
    /** Why this text may reach a client. */
    readonly reason: string;
    /**
     * The most characters published, 1 to 2000. Longer text is cut.
     * @defaultValue 200
     */
    readonly maxLength?: number;
};

/** A published parameter value. */
declare type ParameterValue = boolean | number | string;

/**
 * What a parser may use to read an unknown value safely.
 * Every reader skips getters and shares one property budget with the rest of the pass.
 */
declare interface ParserContext {
    /** The resolved resource limits for this normalization pass. */
    readonly limits: ResourceLimits;
    /** Own data properties of an object, read without invoking getters. Bounded by the shared property budget. */
    inspect(value: unknown): ReadonlyMap<string, unknown>;
    /** Own array elements read without invoking getters, or undefined when the value is not an array. */
    readArray(value: unknown, max?: number): readonly unknown[] | undefined;
    /** Length of an own array, or undefined when the value is not an array. */
    arrayLength(value: unknown): number | undefined;
    /** Registered definition lookup for this normalizer. */
    findDefinition(code: string, version?: number): ErrorDefinition | undefined;
}

/** Instance-scoped parser registry. Normalization works from a frozen snapshot. */
declare class ParserRegistry {
    private readonly parsers;
    constructor(initial?: readonly ErrorParser[]);
    /**
     * Adds a parser. Throws `TypeError` for a bad id, missing functions, a non-finite priority or a duplicate id.
     * @param parser - The parser to add.
     * @returns This registry, so calls chain.
     */
    register(parser: ErrorParser): this;
    /**
     * Removes a parser by id.
     * @param id - The parser id.
     * @returns True when a parser was removed.
     */
    remove(id: string): boolean;
    /**
     * Checks whether a parser id is registered.
     * @param id - The parser id.
     * @returns True when the id is registered.
     */
    has(id: string): boolean;
    /** Parsers in resolution order: priority descending, then id ascending. */
    snapshot(): readonly ErrorParser[];
}

/**
 * What a parser returns for a value it recognizes.
 * Only `definition` is required; the rest add facts for this one occurrence.
 */
declare interface ParserResult {
    /** The identity, category, public message and default retry come from this definition. */
    readonly definition: ErrorDefinition;
    /** Values for the definition's declared parameters. Only those that fit their declarations are public. */
    readonly parameters?: Readonly<Record<string, unknown>>;
    /** The failing fields. Paths and codes are reduced to the publishable form. */
    readonly fields?: readonly PublicFieldProblem[];
    /** Extra facts about this failure, kept in `diagnostics.metadata`. They never reach a client. */
    readonly details?: Readonly<Record<string, unknown>>;
    /** Retry advice for this occurrence. Replaces the definition's default retry. */
    readonly retry?: RetryMetadata;
    /** Server-side detail for this occurrence. It never reaches a client. */
    readonly diagnostics?: {
        /** The original message of the thrown value. */
        readonly message?: string;
        /** Where the error came from, such as a library or call site. */
        readonly source?: string;
        /** The service or library that raised the error, such as `stripe`. */
        readonly provider?: string;
        /** The code the provider used before normalization. */
        readonly originalCode?: string | undefined;
        /** A developer instruction for this occurrence. */
        readonly fix?: string;
        /** Extra key-value facts for diagnostics. They must not repeat the thrown value's text. */
        readonly metadata?: Readonly<Record<string, unknown>>;
        /** Facts that repeat the thrown value's own text. Kept only with `diagnostics: "full"`. */
        readonly thrownMetadata?: Readonly<Record<string, unknown>>;
    };
    /** Information the parser dropped, recorded on the node so the loss is visible. */
    readonly truncations?: readonly TruncationRecord[];
    /** Replaces the structurally found causes when present. */
    readonly causes?: readonly unknown[];
    /** Replaces the structurally found aggregate children when present. */
    readonly aggregate?: readonly unknown[];
}

/** The problem codes a field may carry. Each has the message id `validation.<code>`. */
declare const PROBLEM_CODES: readonly ["invalid", "required", "taken", "mismatch", "string", "number", "integer", "boolean", "date", "array", "object", "literal", "picklist", "email", "url", "uuid", "non_empty", "min_length", "max_length", "length", "min_value", "max_value", "gt_value", "lt_value", "value", "regex", "starts_with", "ends_with", "includes", "check"];

/** One of {@link PROBLEM_CODES}. */
declare type ProblemCode = (typeof PROBLEM_CODES)[number];

/** The part of an error that is safe to send to a client. */
declare interface PublicErrorData {
    /** The definition's default-language message, its placeholders filled from the declared parameters. */
    readonly message: string;
    /** A stable string any i18n tool can key on. */
    readonly messageId: string;
    /** What the reader can do about it; absent when there is nothing for them to do. */
    readonly troubleshooting?: TroubleshootingData;
    /** The declared parameters whose values fit their declarations. */
    readonly parameters?: Readonly<Record<string, ParameterValue>>;
    /** The failing fields. */
    readonly fields?: readonly PublicFieldProblem[];
}

/** One failing field as published: where it is and what is wrong. */
declare interface PublicFieldProblem {
    /** Identifier segments and array indexes, outermost first. Any other segment is `"?"`. */
    readonly path: readonly (string | number)[];
    /** What is wrong with the field. */
    readonly code: ProblemCode;
}

/** A validated, frozen redaction policy from `createRedactionPolicy`. Pass it to serialization and snippet functions. */
declare interface RedactionPolicy {
    /** Extra sensitive key names, lower-cased with punctuation removed. */
    readonly keys: ReadonlySet<string>;
    /** Extra dotted paths, each split into its segments. `*` matches one segment. */
    readonly paths: readonly (readonly string[])[];
    /** Extra patterns, each with the global flag set. */
    readonly patterns: readonly RegExp[];
    /** The custom decision callback, when one was given. */
    readonly shouldRedact: RedactionPolicyOptions["shouldRedact"];
    /** The text that replaces a redacted value. */
    readonly replacement: string;
    /**
     * Where the policy's `values`, in any of their forms, stand in `text`. A function, so that serializing a policy
     * writes none of them out.
     */
    readonly findValues: (text: string) => readonly Span[];
}

/** Redaction policy. Custom rules only ever add protection; the baseline cannot be turned off. */
declare interface RedactionPolicyOptions {
    /**
     * Extra sensitive key names, matched case-insensitively ignoring punctuation.
     * @defaultValue `[]`
     */
    readonly keys?: readonly string[];
    /**
     * Dotted paths such as `public.details.card.number`; `*` matches one segment.
     * @defaultValue `[]`
     */
    readonly paths?: readonly string[];
    /**
     * Extra patterns applied to every string. Matches are replaced. A pattern without the `g` flag gets it.
     * @defaultValue `[]`
     */
    readonly patterns?: readonly RegExp[];
    /**
     * Return true to redact the value. A throw redacts the value.
     * @defaultValue undefined, so only the baseline and your other rules apply.
     */
    readonly shouldRedact?: (info: {
        readonly path: readonly string[];
        readonly key: string;
        readonly value: unknown;
    }) => boolean;
    /**
     * The app's own secrets, such as the values of its secret settings. Each is hidden wherever it stands, as written,
     * URL-encoded (also with `+` for a space) and, when it is 4 characters or more, in base64 and base64url.
     * Short or common values hide ordinary text too.
     * @defaultValue `[]`
     */
    readonly values?: readonly string[];
    /**
     * The text that replaces a redacted value. At most 100 characters, else `createRedactionPolicy` throws.
     * @defaultValue `"[REDACTED]"`
     */
    readonly replacement?: string;
}

/** Hard bounds on the work error-cap does for one error. Anything cut is recorded in `truncated`. */
declare interface ResourceLimits {
    /** Most causes followed in one chain. */
    readonly maxCauseDepth: number;
    /** Most children read from one aggregate. */
    readonly maxAggregateErrors: number;
    /** Most errors read in one pass, causes and children included. */
    readonly maxErrorNodes: number;
    /** Deepest nesting read inside a value. */
    readonly maxTraversalDepth: number;
    /** Most properties read in one pass. */
    readonly maxInspectedProperties: number;
    /** Longest string kept, in characters. */
    readonly maxStringLength: number;
    /** Most metadata entries kept per error. */
    readonly maxMetadataEntries: number;
    /** Largest serialized output, in bytes. The smallest possible error is about 400 bytes, so a lower limit is not met. */
    readonly maxSerializedBytes: number;
    /** Most validation issues read from one result. */
    readonly maxValidationIssues: number;
    /** Most parser runs in one pass. */
    readonly maxParserExecutions: number;
}

/** Whether trying the same call again can succeed. `"unknown"` means the source did not say. */
declare type Retryability = true | false | "unknown";

/** Advice about retrying, from the error source. */
declare interface RetryMetadata {
    /** Whether a retry can succeed. */
    readonly retryable: Retryability;
    /** Milliseconds to wait before retrying, when the source gave a delay. */
    readonly retryAfterMs?: number;
    /** Why the error is or is not retryable, in plain words. */
    readonly reason?: string;
}

/** Source text around the origin: up to 100 characters on each side, and the exact character that triggered the error. */
declare interface SourceSnippet {
    /** Up to 100 characters before the failing character. */
    readonly before: string;
    /** The exact character at the failing line and column. */
    readonly at: string;
    /** Up to 100 characters after it. */
    readonly after: string;
}

/** A stretch of the original text to replace, as `[start, end)` offsets. */
declare type Span = readonly [start: number, end: number];

/** What the reader can do about an error. */
declare type TroubleshootingAction = "retry" | "retry-later" | "wait" | "fix-input" | "check-connection" | "sign-in" | "use-another-method" | "contact-support";

/** Plain-language help for the reader: an id for translation and the kind of action it asks for. */
declare interface TroubleshootingData {
    /** The message id of the help text, so it can be translated like any other message. */
    readonly id: string;
    /** The kind of step the reader should take. */
    readonly action: TroubleshootingAction;
}

/** Why part of an error was dropped. */
declare type TruncationKind = "cause-depth" | "circular" | "aggregate-count" | "error-count" | "string-length" | "incomplete-scan" | "metadata-entries" | "property-limit" | "traversal-depth" | "inspection-failed" | "parser-failed" | "parser-limit" | "redaction-failed" | "unsafe-key" | "validation-issues" | "output-size";

/** Records that information was dropped, so a truncated tree is never mistaken for a complete one. */
declare interface TruncationRecord {
    /** The reason it was dropped. */
    readonly kind: TruncationKind;
    /** The path of the dropped part. */
    readonly where?: string;
    /** How many items were dropped, when counted. */
    readonly omitted?: number;
}

/**
 * The default English text for Valibot issues as a message catalog, one `validation.<type>` entry per issue type.
 * Spread it into your message map and add translations next to it.
 */
export declare const valibotMessages: MessageCatalog;

/** Options for {@link createValibotParser}. */
export declare interface ValibotParserOptions {
    /**
     * The parser id, shown in diagnostics and used to find the parser in a registry.
     * @defaultValue "valibot"
     */
    readonly id?: string;
    /**
     * The parser order. Parsers with a higher number run first.
     * @defaultValue 60
     */
    readonly priority?: number;
}

/** The one validation definition that the Standard Schema and Valibot parsers return. Per-field problems are public fields. */
declare const VALIDATION_INVALID_INPUT: ErrorDefinition<"VALIDATION", "INVALID_INPUT">;

export { }
