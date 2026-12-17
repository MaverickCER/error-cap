/**
 * One check of one contract rule. `run` throws when the rule is broken and returns nothing when it holds, so a case
 * runs under any test framework, or through `runCases`.
 */
export declare interface ConformanceCase<S> {
    /** Stable across releases and unique in its list. */
    readonly id: string;
    /** The guarantee, as one sentence. */
    readonly title: string;
    /** Runs the check on a subject. Throws, or rejects, when the guarantee does not hold. */
    run(subject: S): void | Promise<void>;
}

/** A case that failed. */
export declare interface ConformanceFailure {
    /** The case id. */
    readonly check: string;
    /** What the implementation did. */
    readonly message: string;
}

/** The result of running a list of cases. Assert that `failures` is empty. */
export declare interface ConformanceReport {
    /** True when every case passed. */
    readonly passed: boolean;
    /** Every failed case. */
    readonly failures: readonly ConformanceFailure[];
}

/** A text of the corpus, written whole or in pieces so that no scanner reads the file as holding a secret. */
export declare type CorpusText = string | readonly string[];

/** A namespaced extension category, written `owner:name`, for example `acme:billing`. */
declare type CustomCategory = `${string}:${string}`;

/** The rules of the {@link DatabaseErrorDriver} contract. */
export declare const DATABASE_DRIVER_CASES: readonly ConformanceCase<DatabaseDriverSubject>[];

/** A database driver and errors it is meant to classify. */
export declare interface DatabaseDriverSubject {
    /** The driver to check. */
    readonly driver: DatabaseErrorDriver;
    /** Errors the driver accepts, each with its own `code` string. */
    readonly accepts: readonly Readonly<Record<string, unknown>>[];
}

/**
 * The contract for a database that is not built in: it says whether a driver error is its own and which of the
 * database definitions it means. Check an implementation with the cases in `@maverickcer/error-cap/conformance`.
 */
declare interface DatabaseErrorDriver {
    /** The contract version. */
    readonly contract: 1;
    /** A lower-case name, used in the parser id and in diagnostics. */
    readonly name: string;
    /**
     * The name in `databaseErrors` for a driver error, or undefined when the error is not this database's.
     * @param code - The error's own `code` string.
     * @param fields - The error's own data properties.
     */
    errorName(code: string, fields: ReadonlyMap<string, unknown>): keyof typeof databaseErrors | undefined;
}

/**
 * The database definitions the parser can return: connection failure, unique and other constraint violations,
 * serialization failure, deadlock, resource exhaustion and busy.
 */
declare const databaseErrors: Readonly<{
    /** The connection to the database failed or was lost. */
    CONNECTION_FAILED: ErrorDefinition<"DATABASE", "CONNECTION_FAILED">;
    /** A unique or primary key constraint rejected the value. */
    UNIQUE_VIOLATION: ErrorDefinition<"DATABASE", "UNIQUE_VIOLATION">;
    /** A constraint other than unique rejected the data, such as a foreign key or not null. */
    CONSTRAINT_VIOLATION: ErrorDefinition<"DATABASE", "CONSTRAINT_VIOLATION">;
    /** The transaction conflicted with another and can run again. */
    SERIALIZATION_FAILURE: ErrorDefinition<"DATABASE", "SERIALIZATION_FAILURE">;
    /** The database detected a deadlock and can run the transaction again. */
    DEADLOCK: ErrorDefinition<"DATABASE", "DEADLOCK">;
    /** The database ran out of a resource such as memory or connections. */
    RESOURCE_EXHAUSTED: ErrorDefinition<"DATABASE", "RESOURCE_EXHAUSTED">;
    /** SQLite reported the database as busy or locked. */
    BUSY: ErrorDefinition<"DATABASE", "BUSY">;
}>;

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

/** The rules of the {@link ErrorParser} contract. */
export declare const ERROR_PARSER_CASES: readonly ConformanceCase<ErrorParserSubject>[];

/** The rules of the {@link ErrorStore} contract. Each case needs a new, empty store. */
export declare const ERROR_STORE_CASES: readonly ConformanceCase<ErrorStore>[];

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

/** Narrows `entries` to the errors you want. Every field you set must match. */
declare interface ErrorFilter {
    /** Show this level and above. `info` hides trace and debug; `error` hides user mistakes.
     * @defaultValue undefined, so every level is shown.
     */
    readonly minLevel?: ErrorLevel;
    /**
     * Keep errors in this group or in a sub-group, so `payments` also matches `payments:refunds`.
     * @defaultValue undefined, so every group is shown.
     */
    readonly group?: string;
    /**
     * Keep errors with this exact code.
     * @defaultValue undefined, so every code is shown.
     */
    readonly code?: string;
    /**
     * Keep errors with this exact category.
     * @defaultValue undefined, so every category is shown.
     */
    readonly category?: string;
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

/** A parser and at least one thrown value it is meant to recognize. */
export declare interface ErrorParserSubject {
    /** The parser to check. */
    readonly parser: ErrorParser;
    /** Thrown values the parser accepts. */
    readonly accepts: readonly unknown[];
}

/** An in-memory list of errors grouped by fingerprint, made by `createErrorStore`. */
declare interface ErrorStore {
    /** The contract version. */
    readonly contract: 1;
    /** Pass to `normalize`'s `hooks.onNormalized`. */
    readonly onNormalized: (error: NormalizedError) => void;
    /** The stored errors that match `filter`, most recently seen first. */
    entries(filter?: ErrorFilter): readonly StoredError[];
    /** Total errors seen, including those whose entry was dropped. */
    readonly total: () => number;
    /** Calls `listener` after every change; returns the function that stops it. */
    subscribe(listener: () => void): () => void;
    /** Drops every entry, resets the total to zero and notifies listeners. */
    clear(): void;
}

/** One failing field: where it is, what is wrong and its message id. */
declare interface FieldProblem extends PublicFieldProblem {
    /** `validation.<code>`, the key translators use for this problem. */
    readonly messageId: string;
    /** The interpolated text. Set only by {@link MessageResolver.resolve}, and only when text for `messageId` exists. */
    readonly message?: string;
}

/** A JSON-safe value. */
declare type JsonValue = null | boolean | number | string | readonly JsonValue[] | {
    readonly [key: string]: JsonValue;
};

/**
 * How a locale was chosen. `exact` is the requested tag, `fallback` an explicit fallback, `language` a truncated tag
 * and `default` the default locale.
 */
declare type LocaleMatch = "exact" | "fallback" | "language" | "default";

/** The rules of the {@link MessageResolver} contract. */
export declare const MESSAGE_RESOLVER_CASES: readonly ConformanceCase<MessageResolver>[];

/** Looks up text and builds localized messages for errors. Create one with {@link createMessageResolver}. */
declare interface MessageResolver {
    /** The contract version. */
    readonly contract: 1;
    /** Every locale that has text in the catalog, lower-case. */
    readonly supportedLocales: readonly string[];
    /** Text for one id: the catalog in the best locale, then the default locale, then the definition's English. */
    text(messageId: string, request?: ResolveRequest): {
        /** The interpolated text. */
        text: string;
        /** The locale of `text`, or `"und"` for a definition's English default. */
        locale: string;
        /** How the text was found. */
        via: ResolvedMessage["via"];
    } | undefined;
    /** Message and troubleshooting for an error, in the reader's best language. Never throws and never returns empty text. */
    resolve(error: NormalizedError, request?: ResolveRequest): ResolvedMessage;
}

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

/**
 * The corpus as conformance cases, one for each input. Pick the families your redaction covers with `rules`.
 *
 * @param corpus - The parsed `redaction-corpus.json`.
 * @param rules - The families to check. All of them when left out.
 * @returns The frozen case list, for `runCases`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { redactionCases, runCases, type RedactionCorpus } from "@maverickcer/error-cap/conformance"
 *
 * declare const corpus: RedactionCorpus
 * declare const redact: (text: string, values: readonly string[]) => string
 * const report = await runCases(redactionCases(corpus, ["url", "name", "value"]), () => redact)
 * console.log(report.failures)
 * ```
 * @defaultValue rules Every family in the corpus.
 */
export declare function redactionCases(corpus: RedactionCorpus, rules?: readonly string[]): readonly ConformanceCase<RedactionSubject>[];

/** The shape of `@maverickcer/error-cap/redaction-corpus.json`. */
export declare interface RedactionCorpus {
    /** Inputs from which every `hidden` string must be gone. */
    readonly mustHide: readonly RedactionCorpusCase[];
    /** Inputs that must come out unchanged. */
    readonly mustKeep: readonly RedactionCorpusCase[];
}

/** One input of `redaction-corpus.json`. */
export declare interface RedactionCorpusCase {
    /** Stable across releases and unique in the corpus. */
    readonly id: string;
    /** The family of rules: "json", "url", "name", "shape", "value" or "view". */
    readonly rule: string;
    /** The input. */
    readonly text: CorpusText;
    /** Strings that must not be left after redaction. */
    readonly hidden?: readonly CorpusText[];
    /** The app's own secrets, for the policy's `values`. */
    readonly values?: readonly string[];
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

/** The redaction under test: the text with its secrets replaced, given the app's own secrets. */
export declare type RedactionSubject = (text: string, values: readonly string[]) => string;

/** The result of {@link MessageResolver.resolve}: the reader's message, its locale, and optional help and field messages. */
declare interface ResolvedMessage {
    /** The message id of the error. */
    readonly messageId: string;
    /** The interpolated text in the chosen locale, or the error's own public message when no text was found. */
    readonly message: string;
    /** The locale `message` is in, or `"und"` when the text is the definition's English default. */
    readonly locale: string;
    /** How the text was found: a locale match, `definition` for the English default, or `error` for the error's own message. */
    readonly via: LocaleMatch | "definition" | "error";
    /** The next step for the reader. Present when the error has troubleshooting. */
    readonly troubleshooting?: {
        /** The troubleshooting message id. */
        readonly id: string;
        /** What the reader should do. */
        readonly action: TroubleshootingAction;
        /** The help text, when the catalog or a definition has it for this id. */
        readonly text?: string;
        /** The locale of `text`, or `"und"` for a definition's English default. */
        readonly locale?: string;
    };
    /** Field paths for a validation error, so the client can place messages by the fields. */
    readonly fields?: readonly FieldProblem[];
}

/** What one reader asks for: their languages and any extra interpolation values. */
declare interface ResolveRequest {
    /**
     * Preferred locales, best first.
     * @defaultValue undefined, so `acceptLanguage` is read, then the default locale applies.
     */
    readonly locales?: readonly string[];
    /** An Accept-Language header; used when `locales` is not given.
     * @defaultValue undefined
     */
    readonly acceptLanguage?: string;
    /**
     * Extra or overriding interpolation values.
     * @defaultValue undefined, so only the error's own public parameters are used.
     */
    readonly values?: Readonly<Record<string, string | number | boolean>>;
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

/**
 * Runs each case on a fresh subject.
 *
 * @param cases - A case list from this entry.
 * @param create - Makes the subject for one case.
 * @returns The failed cases.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Never throws for a broken subject.
 * @example
 * ```ts
 * import { ERROR_STORE_CASES, runCases } from "@maverickcer/error-cap/conformance"
 * import { createErrorStore } from "@maverickcer/error-cap"
 *
 * const report = await runCases(ERROR_STORE_CASES, () => createErrorStore())
 * console.log(report.passed)
 * ```
 */
export declare function runCases<S>(cases: readonly ConformanceCase<S>[], create: () => S): Promise<ConformanceReport>;

/** The rules of the `read` function given to `attachSourceSnippet`. */
export declare const SOURCE_READER_CASES: readonly ConformanceCase<SourceSnippetOptions["read"]>[];

/** Source text around the origin: up to 100 characters on each side, and the exact character that triggered the error. */
declare interface SourceSnippet {
    /** Up to 100 characters before the failing character. */
    readonly before: string;
    /** The exact character at the failing line and column. */
    readonly at: string;
    /** Up to 100 characters after it. */
    readonly after: string;
}

/** Options for {@link attachSourceSnippet}. */
declare interface SourceSnippetOptions {
    /**
     * The policy that redacts secrets from the snippet.
     * @defaultValue DEFAULT_REDACTION
     */
    readonly redaction?: RedactionPolicy;
    /**
     * Returns the source text for a file path, for example the original source found through a source map, or
     * `undefined` for a file you will not show. A stack is text and can name any path, so this entry opens no file
     * itself: your reader decides which paths are source files.
     */
    readonly read: (file: string) => Promise<string | undefined>;
}

/** A stretch of the original text to replace, as `[start, end)` offsets. */
declare type Span = readonly [start: number, end: number];

/** One row of the store: the latest error for a fingerprint plus how often it happened. */
declare interface StoredError {
    /** The key that groups errors that are the same problem. */
    readonly fingerprint: string;
    /** The most recent error with this fingerprint. */
    readonly error: NormalizedError;
    /** How many errors share this fingerprint. */
    readonly count: number;
    /** When the first error with this fingerprint arrived. Present only when a clock was given. */
    readonly firstSeen?: number;
    /** When the latest error with this fingerprint arrived. Present only when a clock was given. */
    readonly lastSeen?: number;
}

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

export { }
