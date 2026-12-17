/** The operation was cancelled, for example by an abort signal. */
declare const CORE_CANCELLED: ErrorDefinition<"CORE", "CANCELLED">;

/** The operation took longer than its time limit. */
declare const CORE_TIMEOUT: ErrorDefinition<"CORE", "TIMEOUT">;

/**
 * Creates a parser for network failures. It reads system and undici error codes on the error or on its direct
 * `cause`, and never reads the message. Use it for errors thrown by `fetch` or by Node's network layer.
 *
 * @param options - The parser id (default "fetch.network") and the priority (default 90, higher runs first).
 * @returns A parser to pass to `createNormalizer` in the `parsers` option.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * Codes such as ETIMEDOUT map to the core timeout and UND_ERR_ABORTED maps to the core cancellation.
 * @example
 * ```ts
 * import { createNormalizer } from "@maverickcer/error-cap"
 * import { createFetchErrorParser } from "@maverickcer/error-cap/fetch"
 *
 * const normalizer = createNormalizer({ parsers: [createFetchErrorParser()] })
 * const failure = Object.assign(new Error("fetch failed"), { cause: { code: "ECONNREFUSED" } })
 * console.log(normalizer.normalize(failure).identity.code) // "NETWORK.CONNECTION_REFUSED"
 * ```
 */
export declare function createFetchErrorParser(options?: {
    readonly id?: string;
    readonly priority?: number;
}): ErrorParser<FetchDefinition>;

/** A namespaced extension category, written `owner:name`, for example `acme:billing`. */
declare type CustomCategory = `${string}:${string}`;

/** Looks up registered definitions by code, alias and version. Each normalizer owns one, and it always includes the `CORE` definitions. */
declare class DefinitionRegistry {
    private readonly byCode;
    private readonly byAlias;
    constructor(sources?: readonly (ErrorDefinition | {
        readonly definitions: readonly ErrorDefinition[];
    })[]);
    private add;
    /**
     * Exact version when given, otherwise the highest registered version. A code may also be an alias, which finds
     * the newest version that declares it.
     * @param code - The full code or an alias.
     * @param version - The version to find.
     * @returns The definition, or undefined when none matches.
     */
    find(code: string, version?: number): ErrorDefinition | undefined;
}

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

/** The definitions the fetch parser can return: the network definitions, the core timeout and the core cancellation. */
export declare type FetchDefinition = (typeof networkErrors)[keyof typeof networkErrors] | typeof CORE_TIMEOUT | typeof CORE_CANCELLED;

/** Options for {@link normalizeHttpResponse}. They extend the normalizer options, which are used when no `normalizer` is given. */
export declare interface HttpNormalizeOptions extends NormalizeOptions {
    /**
     * A normalizer to reuse. When set, the inherited normalizer options are ignored.
     * @defaultValue undefined, so a normalizer is created from the inherited options.
     */
    readonly normalizer?: Normalizer;
    /**
     * A clock that returns epoch milliseconds, needed only to read a date-form Retry-After.
     * @defaultValue undefined, so a date-form Retry-After is ignored and only whole seconds are read.
     */
    readonly now?: () => number;
}

/** An HTTP response that carries an error, in the minimal shape {@link normalizeHttpResponse} reads. */
export declare interface HttpResponseInput {
    /** The HTTP status code. It must be an integer from 100 to 599. */
    readonly status: number;
    /**
     * The status text. Only the first 100 characters are kept, in diagnostics.
     * @defaultValue undefined, so no status text is recorded.
     */
    readonly statusText?: string;
    /**
     * A plain record or anything with `get(name)`. Only `retry-after` is read.
     * @defaultValue undefined, so no retry delay is read.
     */
    readonly headers?: Readonly<Record<string, string>> | {
        /** Returns the header value for a name, or null or undefined when it is absent. */
        get(name: string): string | null | undefined;
    };
    /**
     * The already parsed body, for example a provider error payload.
     * @defaultValue undefined, so an empty object is normalized.
     */
    readonly body?: unknown;
}

/** A JSON-safe value. */
declare type JsonValue = null | boolean | number | string | readonly JsonValue[] | {
    readonly [key: string]: JsonValue;
};

/**
 * The network definitions the fetch parser can return: connection refused, connection reset, DNS failure and an
 * invalid address.
 * Timeouts and cancellations use the core definitions instead.
 */
export declare const networkErrors: Readonly<{
    /** The server refused the connection (ECONNREFUSED). */
    CONNECTION_REFUSED: ErrorDefinition<"NETWORK", "CONNECTION_REFUSED">;
    /** The connection closed early (ECONNRESET and undici socket codes). */
    CONNECTION_RESET: ErrorDefinition<"NETWORK", "CONNECTION_RESET">;
    /** The host name did not resolve (ENOTFOUND and EAI_AGAIN). */
    DNS_FAILED: ErrorDefinition<"NETWORK", "DNS_FAILED">;
    /** The address given to `fetch` was not a valid URL (ERR_INVALID_URL). */
    INVALID_URL: ErrorDefinition<"NETWORK", "INVALID_URL">;
}>;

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
 * Normalizes an HTTP response that carries an error. The status is kept as diagnostic metadata only; it never sets
 * the category or retryability. The body goes through the normalizer so provider parsers apply.
 *
 * @param given - The status, optional status text and headers, and the parsed body.
 * @param settings - A normalizer to reuse or normalizer options, plus a clock for date-form Retry-After.
 * @returns The normalized error, with the status in diagnostics and `retryAfterMs` set from the Retry-After header,
 * never more than 24 hours (86,400,000 ms) because the server controls the value.
 * A status that is not an integer from 100 to 599 is left out of the diagnostics; the error is still built.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * A Retry-After from the body's parser is kept; the header fills it only when the parser left it empty.
 * @example
 * ```ts
 * import { normalizeHttpResponse } from "@maverickcer/error-cap/fetch"
 * import { createStripeErrorParser } from "@maverickcer/error-cap/stripe"
 *
 * const error = normalizeHttpResponse(
 *   { status: 429, headers: { "retry-after": "7" }, body: { error: { type: "rate_limit_error", doc_url: "<stripe docs url>" } } },
 *   { parsers: [createStripeErrorParser()] },
 * )
 * console.log(error.retry.retryAfterMs) // 7000
 * ```
 */
export declare function normalizeHttpResponse(given: HttpResponseInput, settings?: HttpNormalizeOptions): NormalizedError;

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

/** A reusable normalizer made by `createNormalizer`. It holds one set of limits, definitions and parsers. */
declare interface Normalizer {
    /**
     * Turns any thrown value into a normalized error. Never throws for any input.
     * It throws `TypeError` only for a `call.parser` id that is not registered or an invalid `call.context`.
     * @param input - The value to normalize.
     * @param call - Per-call overrides for the context and the forced parser id.
     * @returns The frozen normalized error.
     */
    normalize(input: unknown, call?: {
        readonly context?: ErrorContext;
        readonly parser?: string;
    }): NormalizedError;
    /** The resolved resource limits. */
    readonly limits: ResourceLimits;
    /** The registered definitions, including the `CORE` ones. */
    readonly definitions: DefinitionRegistry;
    /** The parser registry in use. */
    readonly parsers: ParserRegistry;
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

export { }
