/** Waiting helpers shared by `tryCatch` and `guard`. They read no environment and no file. */
/** The part of `AbortSignal` that tryCatch uses, so no DOM types are needed. */
export declare interface AbortSignalLike {
    /** True once the signal has fired. */
    readonly aborted: boolean;
    /** Registers `listener` to run when the signal fires. */
    addEventListener(type: "abort", listener: () => void): void;
    /** Removes a listener added with `addEventListener`. */
    removeEventListener(type: "abort", listener: () => void): void;
}

/**
 * Every value in order, or the first failure.
 *
 * @param results - Result pairs, for example from several calls of your own.
 * @returns A success pair of the data in order, or the first failure pair. A thing that is not a pair gives `CORE.INVALID_INPUT`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { all, ok } from "@maverickcer/error-cap"
 *
 * const [values] = all([ok(1), ok("a")])
 * ```
 */
export declare function all<const R extends readonly Result<unknown, NormalizedError>[]>(results: R): Result<{
    -readonly [K in keyof R]: OkOf<R[K]>;
}, ErrOf<R[number]> | NormalizedError<"CORE.INVALID_INPUT">>;

/** What a thrown class that carries a plain `code` looks like. */
declare interface CodeCarrier {
    /** The code it carries. */
    readonly code: string;
}

/** The fields every definition input has, whatever its audience. */
declare interface CommonDefinitionInput<Ns extends string, Code extends string> {
    /** Upper-case package or product name, up to 32 characters, such as `PAYMENT`. */
    readonly namespace: Ns;
    /** Upper-case code within the namespace, up to 64 characters, such as `INSUFFICIENT_FUNDS`. */
    readonly code: Code;
    /**
     * The version of this definition. Raise it when the meaning of the error changes.
     * @defaultValue 1
     */
    readonly version?: number;
    /** What kind of failure this is. Use a built-in category or a custom `prefix:name` one. */
    readonly category: ErrorCategory | CustomCategory;
    /**
     * The i18n key, at most 500 characters.
     * @defaultValue The lower-cased identity, for example `payment.insufficient_funds`.
     */
    readonly messageId?: string;
    /**
     * How serious it is for the people running the system.
     * @defaultValue Derived from the category and next step: `info` for fix-input, validation, cancellation and not-found, `warning` for likely transient or access problems, otherwise `error`.
     */
    readonly level?: ErrorLevel;
    /**
     * Groups for dashboards, `package` or `package:feature`; lower case. A package names its own, and consumers add more.
     * @defaultValue No groups.
     */
    readonly groups?: readonly string[];
    /**
     * A second, older code this error is also known by, for example `result/invalid-input`. Normalizing a value whose `code` is the alias finds this definition.
     * @defaultValue No alias.
     */
    readonly alias?: string;
    /**
     * A template for `diagnostics.message`, filled from the redacted metadata, then the redacted parameters, like
     * `public.message`. Shown only in diagnostics, never to the client.
     * @defaultValue No developer message.
     */
    readonly developerMessage?: string;
    /**
     * What a developer does to fix this error, in plain words. A template filled like `developerMessage`. Shown only in
     * diagnostics, never to the client.
     * @defaultValue No fix text.
     */
    readonly developerFix?: string;
    /**
     * A page that explains the error, for developers.
     * @defaultValue No link.
     */
    readonly docs?: string;
    /**
     * A note for translators: where the text appears and what its parameters mean.
     * @defaultValue No note.
     */
    readonly context?: string;
    /**
     * A page title for the error report.
     * @defaultValue No title.
     */
    readonly title?: string;
    /**
     * A one-paragraph summary for the error report.
     * @defaultValue No summary.
     */
    readonly summary?: string;
    /**
     * The first package version that emits this error, for the error report.
     * @defaultValue No version.
     */
    readonly since?: string;
    /**
     * The HTTP status the owner suggests, an integer from 100 to 599. Applied only through `httpStatusFrom`.
     * @defaultValue No status.
     */
    readonly httpStatus?: number;
    /**
     * Where the error shows up for the package's users. Documentation only; used by the error report.
     * @defaultValue `["thrown", "returned", "experienced"]`
     */
    readonly surfaces?: readonly ("thrown" | "returned" | "experienced")[];
    /**
     * The values this error may carry publicly, each with its type. A value that is not declared here, or does not fit
     * its declaration, stays out of the public data.
     * @defaultValue No parameters.
     */
    readonly parameters?: Readonly<Record<string, ParameterSpec>>;
    /**
     * Whether and when a caller may retry.
     * @defaultValue `{ retryable: "unknown" }`
     */
    readonly retry?: RetryMetadata;
    /**
     * Marks the definition as deprecated and says what replaces it.
     * @defaultValue Not deprecated.
     */
    readonly deprecated?: DeprecationInfo;
    /**
     * Who owns this definition, for example a package or team name.
     * @defaultValue No owner.
     */
    readonly owner?: string;
    /**
     * When set, only these diagnostic metadata keys are kept for this error.
     * @defaultValue All metadata keys are kept.
     */
    readonly diagnosticMetadataKeys?: readonly string[];
}

/**
 * Says whether `text` holds something the policy would replace: the same rules as redaction, without the result.
 *
 * @param text - The text to read. Text longer than 65,536 characters answers true, because it is not all read.
 * @param policy - The rules to apply.
 * @returns True when redaction would replace any part of `text`, or when a rule of yours threw.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. A false answer is not a promise that the text
 * holds no secret: redaction covers the kinds listed in `PRIVACY.md`.
 * @example
 * ```ts
 * import { containsSecret, createRedactionPolicy } from "@maverickcer/error-cap"
 *
 * const policy = createRedactionPolicy({ values: ["correct-horse-battery"] })
 * containsSecret("login failed for correct-horse-battery", policy) // true
 * ```
 * @defaultValue policy The baseline policy, with no custom rules.
 */
export declare function containsSecret(text: string, policy?: RedactionPolicy): boolean;

/** A handler you gave `match` threw. */
export declare const CORE_CALLBACK_FAILED: ErrorDefinition<"CORE", "CALLBACK_FAILED">;

/** The operation was cancelled, for example by an abort signal. */
export declare const CORE_CANCELLED: ErrorDefinition<"CORE", "CANCELLED">;

/** A package reached a state its own code rules out. */
export declare const CORE_INTERNAL_DEFECT: ErrorDefinition<"CORE", "INTERNAL_DEFECT">;

/** The caller gave the library input it cannot use, so the request could not start. */
export declare const CORE_INVALID_INPUT: ErrorDefinition<"CORE", "INVALID_INPUT">;

/** The operation took longer than its time limit. */
export declare const CORE_TIMEOUT: ErrorDefinition<"CORE", "TIMEOUT">;

/** Nothing recognized the thrown value. Also the fallback when inspection fails. */
export declare const CORE_UNKNOWN: ErrorDefinition<"CORE", "UNKNOWN">;

/** The current runtime lacks a feature the call needs. */
export declare const CORE_UNSUPPORTED_RUNTIME: ErrorDefinition<"CORE", "UNSUPPORTED_RUNTIME">;

/** The built-in `CORE` definitions, keyed by short code. Every normalizer knows them without registration. */
export declare const coreErrors: Readonly<{
    /** `CORE.INVALID_INPUT`: The caller gave the library input it cannot use, so the request could not start. */
    INVALID_INPUT: ErrorDefinition<"CORE", "INVALID_INPUT">;
    /** `CORE.UNSUPPORTED_RUNTIME`: The current runtime lacks a feature the call needs. */
    UNSUPPORTED_RUNTIME: ErrorDefinition<"CORE", "UNSUPPORTED_RUNTIME">;
    /** `CORE.UNKNOWN`: Nothing recognized the thrown value. Also the fallback when inspection fails. */
    UNKNOWN: ErrorDefinition<"CORE", "UNKNOWN">;
    /** `CORE.CANCELLED`: The operation was cancelled, for example by an abort signal. */
    CANCELLED: ErrorDefinition<"CORE", "CANCELLED">;
    /** `CORE.TIMEOUT`: The operation took longer than its time limit. */
    TIMEOUT: ErrorDefinition<"CORE", "TIMEOUT">;
    /** `CORE.DESERIALIZATION_FAILED`: A serialized error could not be read back. */
    DESERIALIZATION_FAILED: ErrorDefinition<"CORE", "DESERIALIZATION_FAILED">;
    /** `CORE.UNSUPPORTED_SCHEMA`: A serialized error uses a schema version this package does not support. */
    UNSUPPORTED_SCHEMA: ErrorDefinition<"CORE", "UNSUPPORTED_SCHEMA">;
    /** `CORE.INTERNAL_DEFECT`: A package reached a state its own code rules out. */
    INTERNAL_DEFECT: ErrorDefinition<"CORE", "INTERNAL_DEFECT">;
    /** `CORE.CALLBACK_FAILED`: A handler you gave `match` threw. */
    CALLBACK_FAILED: ErrorDefinition<"CORE", "CALLBACK_FAILED">;
}>;

/**
 * Builds a redaction policy. The baseline rules in `PRIVACY.md` always apply. Your rules only add protection.
 *
 * @param options - Extra keys, paths, patterns, your secret values, a decision callback and the replacement text.
 * @returns A frozen policy. Pass it as `redaction` to `serializeError` or as `policy` to `extractSnippet`.
 * @throws TypeError when `replacement` is not a string of at most 100 characters, a key, path or value is not a non-empty string, or a pattern is not a `RegExp`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { createRedactionPolicy, serializeError, normalizeError } from "@maverickcer/error-cap"
 *
 * const redaction = createRedactionPolicy({ keys: ["customerNote"], replacement: "[HIDDEN]" })
 * const json = serializeError(normalizeError(new Error("boom")), { redaction })
 * ```
 * @defaultValue options `{}`, which gives the baseline policy.
 */
export declare function createRedactionPolicy(options?: RedactionPolicyOptions): RedactionPolicy;

/** A namespaced extension category, written `owner:name`, for example `acme:billing`. */
export declare type CustomCategory = `${string}:${string}`;

/**
 * The resource limits used when you pass none. They cap how much of a hostile or huge error is read, so
 * normalization stays bounded. Override single values with `resolveLimits`.
 */
export declare const DEFAULT_LIMITS: ResourceLimits;

/**
 * Declares one error and returns its frozen definition.
 * Throws `TypeError` when the namespace, code, category, message, parameters, groups or retry are invalid.
 * @param input - The error declaration.
 * @returns The frozen definition. Its `create` method builds throwable errors.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { defineError } from "@maverickcer/error-cap"
 *
 * const insufficientFunds = defineError({
 *   namespace: "PAYMENT",
 *   code: "INSUFFICIENT_FUNDS",
 *   category: "payment",
 *   publicMessage: "The balance is too low.",
 *   troubleshooting: { text: "Add funds and try again.", action: "retry" },
 * })
 * throw insufficientFunds.create()
 * ```
 */
export declare function defineError<Ns extends string, Code extends string>(input: ErrorDefinitionInput<Ns, Code>): ErrorDefinition<Ns, Code>;

/**
 * Groups definitions of one namespace into a catalog.
 * Throws `TypeError` when an entry was not made by `defineError`, has another namespace, or is keyed by a different code.
 * @param input - The namespace and the definitions keyed by short code.
 * @returns The frozen catalog.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { defineError, defineErrorCatalog } from "@maverickcer/error-cap"
 *
 * const catalog = defineErrorCatalog({
 *   namespace: "PAYMENT",
 *   errors: {
 *     DECLINED: defineError({
 *       namespace: "PAYMENT",
 *       code: "DECLINED",
 *       category: "payment",
 *       publicMessage: "The payment was declined.",
 *       troubleshooting: null,
 *     }),
 *   },
 * })
 * catalog.errors.DECLINED.identity.code // "PAYMENT.DECLINED"
 * ```
 */
export declare function defineErrorCatalog<Ns extends string, E extends Readonly<Record<string, ErrorDefinition>>>(input: {
    readonly namespace: Ns;
    readonly errors: E;
}): ErrorCatalog<Ns, E>;

/**
 * Declares a whole catalog from plain entries. Each key is the short code. `docs` of an entry defaults to
 * `docsBase + "/" + NAMESPACE.CODE`, and `groups` and `owner` default to the ones given here.
 * Throws `TypeError` when an entry is invalid, like `defineError`.
 *
 * @param input - The namespace, optional shared `docsBase`, `groups` and `owner`, and the entries keyed by short code.
 * @returns The frozen catalog.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { defineErrors } from "@maverickcer/error-cap"
 *
 * const catalog = defineErrors({
 *   namespace: "ORDERS",
 *   errors: {
 *     MISSING: { category: "not-found", publicMessage: "No such order.", troubleshooting: null },
 *   },
 * })
 * catalog.errors.MISSING.identity.code // "ORDERS.MISSING"
 * ```
 */
export declare function defineErrors<Ns extends string, I extends Readonly<Record<string, DistributiveOmit<ErrorDefinitionInput, "namespace" | "code">>>>(input: {
    readonly namespace: Ns;
    readonly docsBase?: string;
    readonly groups?: readonly string[];
    readonly owner?: string;
    readonly errors: I;
}): ErrorCatalog<Ns, {
    readonly [K in keyof I]: ErrorDefinition<Ns, K & string>;
}>;

/** Something that supplies definitions: one definition, or a catalog or any object with a `definitions` list. */
export declare type DefinitionSource = ErrorDefinition | {
    /** The definitions this source supplies. */
    readonly definitions: readonly ErrorDefinition[];
};

/** Marks an error as retired, so callers can move to its replacement. */
export declare interface DeprecationInfo {
    /** The package version that deprecated it. */
    readonly since: string;
    /** The code that replaces it. */
    readonly replacedBy?: string;
    /** The code is no longer emitted. */
    readonly retired?: boolean;
}

/** Server-side detail that can hold sensitive text. It is redacted, and it never goes to a client. */
export declare interface DiagnosticErrorData {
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

declare type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * Builds a failure pair from an error you already have, such as one from `normalizeError`.
 *
 * @param error - The normalized error.
 * @returns A frozen `[undefined, error]`. Anything that is not a normalized error gives `CORE.INVALID_INPUT`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { err, normalizeError } from "@maverickcer/error-cap"
 *
 * const [, error] = err(normalizeError(new Error("boom")))
 * ```
 */
export declare function err<E extends NormalizedError>(error: E): readonly [data: undefined, error: E];

/** The error type of a failure pair. */
export declare type ErrOf<R> = R extends readonly [data: undefined, error: infer E] ? E extends undefined ? never : E : never;

/** Every level from least to most severe. */
export declare const ERROR_LEVELS: readonly ErrorLevel[];

/**
 * A frozen set of definitions for one namespace, made by `defineErrorCatalog`.
 * Pass it to the `definitions` option so its errors resolve.
 */
export declare interface ErrorCatalog<Ns extends string, E extends Readonly<Record<string, ErrorDefinition>>> {
    /** The namespace every entry belongs to. */
    readonly namespace: Ns;
    /** The definitions keyed by their short code. */
    readonly errors: E;
    /** The same definitions as a list. */
    readonly definitions: readonly ErrorDefinition[];
}

/** The built-in category vocabulary (taxonomy version 1). */
export declare type ErrorCategory = "validation" | "authentication" | "authorization" | "payment" | "network" | "database" | "timeout" | "cancellation" | "configuration" | "conflict" | "not-found" | "rate-limit" | "resource-exhausted" | "unavailable" | "integrity" | "serialization" | "runtime" | "unknown";

/** Where and for whom an error happened. The caller supplies it; error-cap never invents ids. */
export declare interface ErrorContext {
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
export declare interface ErrorDefinition<Ns extends string = string, Code extends string = string> {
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

/**
 * What an author writes to declare one error.
 * Pass it to `defineError`. Optional fields get the defaults noted on each property.
 *
 * With `audience: "maintainer"` the error needs no public text: a generic sentence is used, and the error publishes no
 * values: `init.parameters` and `init.fields` move to `diagnostics.metadata`.
 */
export declare type ErrorDefinitionInput<Ns extends string = string, Code extends string = string> = CommonDefinitionInput<Ns, Code> & ({
    /**
     * Who the text is for.
     * @defaultValue "user"
     */
    readonly audience?: "user";
    /** Safe default-language (English) message. Written by the owner, never taken from a thrown value. */
    readonly publicMessage: string;
    /**
     * What the reader can do, in plain words, or `null` when there is nothing for them to do. The text is the
     * default-language value of `id` (default `<messageId>.troubleshooting`).
     */
    readonly troubleshooting: TroubleshootingInput | null;
} | {
    /** Only the maintainer reads the details: the error publishes no values and a generic sentence. */
    readonly audience: "maintainer";
    /** @defaultValue "Something went wrong on our side." */
    readonly publicMessage?: string;
    /** @defaultValue null, so the reader is offered no next step. */
    readonly troubleshooting?: TroubleshootingInput | null;
});

/**
 * The docs page of an error code: the cleaned base URL, `/`, then the code.
 *
 * @param code - A well-formed code.
 * @param baseUrl - The base of your error pages.
 * @returns The URL, or the error of the part that cannot be used. A malformed code never becomes part of a URL.
 * @remarks Runtimes: any runtime with ES2022 and `URL`.
 * @example
 * ```ts
 * import { errorDocsUrl } from "@maverickcer/error-cap"
 *
 * declare const errorPages: string // the address of your error pages
 *
 * const [url] = errorDocsUrl("APP.MISSING", errorPages)
 * ```
 */
export declare function errorDocsUrl(code: string, baseUrl: string): Result<string>;

/** The stable identity of an error: who owns it, its full code and the version of its meaning. */
export declare interface ErrorIdentity<C extends string = string> {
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
export declare interface ErrorInit {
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
export declare type ErrorLevel = "trace" | "debug" | "info" | "warning" | "error" | "fatal";

/** Where in the code the error was raised, from the first stack frame outside `node_modules` and runtime internals. */
export declare interface ErrorOrigin {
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
 * Builds a failure pair from one of your definitions, without throwing anything.
 *
 * @param definition - The definition from `defineError`.
 * @param init - The parameters, fields, metadata, cause or fix of this occurrence.
 * @param options - The context, redaction, diagnostics level and limits. The definition is registered for you.
 * @returns A frozen `[undefined, error]` whose code is the definition's. Nothing of the cause but its type and code
 *   is kept unless `options.normalizeCause` reads it.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { defineError, fail } from "@maverickcer/error-cap"
 *
 * const Missing = defineError({
 *   namespace: "APP",
 *   code: "MISSING",
 *   category: "not-found",
 *   publicMessage: "No such order.",
 *   troubleshooting: null,
 * })
 * const [, error] = fail(Missing, { metadata: { orderId: "o1" } })
 * ```
 */
export declare function fail<N extends string, C extends string>(definition: ErrorDefinition<N, C>, init?: ErrorInit, options?: FailOptions): readonly [data: undefined, error: NormalizedError<`${N}.${C}`>];

/** Options for {@link fail} and the other calls that build an error from your own code. */
export declare interface FailOptions {
    /**
     * Trusted, explicitly supplied context for the error.
     * @defaultValue No context.
     */
    readonly context?: ErrorContext;
    /**
     * Extra dashboard groups, `package` or `package:feature`.
     * @defaultValue No extra groups.
     */
    readonly groups?: readonly string[];
    /**
     * Extra redaction on top of the mandatory baseline.
     * @defaultValue The default redaction policy.
     */
    readonly redaction?: RedactionPolicy;
    /**
     * "authored" keeps text your definitions and calls wrote, `metadata`, and each cause's type name and `code` (the code
     * only when it matches `^[A-Za-z0-9_.:-]{1,64}$`, after redaction). "off" builds no `diagnostics` block on the
     * error, its causes or its aggregate children.
     * @defaultValue "authored"
     */
    readonly diagnostics?: "authored" | "off";
    /**
     * Bounds, such as `maxAggregateErrors` for a long list of problems.
     * @defaultValue DEFAULT_LIMITS
     */
    readonly limits?: Partial<ResourceLimits>;
    /**
     * How to read `init.cause`. The default keeps only its type name and `code`: never its message or stack. An app that
     * wants more passes its normalizer: `(thrown) => normalizer.normalize(thrown)`.
     * @defaultValue undefined, so only the type name and code are kept.
     */
    readonly normalizeCause?: (thrown: unknown) => NormalizedError;
    /**
     * Called once with the finished error. A throw is ignored.
     * @defaultValue No callback.
     */
    readonly onError?: (error: NormalizedError) => void;
}

/**
 * Turns a received problem body back into an error. The body is untrusted: all published text comes from the local
 * definition that matches `code`; `detail`, `title` and every extension are never copied into `public`. A parameter is
 * kept only when the definition declares it and the value fits.
 * An unmatched or missing code gives `CORE.UNKNOWN`, with the remote code in `diagnostics.originalCode` when it matches
 * the code grammar. `retryable` is read when it is a boolean, `retryAfterSeconds` when it is a safe integer up to one
 * year. Field problems keep identifier path segments (any other shows as `?`) and a listed code.
 *
 * @param body - A parsed response body.
 * @param sources - The definitions or catalogs that may match the body's code. The `CORE` definitions always do.
 * @returns A built error. It never throws.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { fromProblemDetails } from "@maverickcer/error-cap"
 *
 * const error = fromProblemDetails({ code: "CORE.TIMEOUT", status: 504 })
 * error.identity.code // "CORE.TIMEOUT"
 * ```
 */
export declare function fromProblemDetails(body: unknown, sources?: readonly DefinitionSource[]): NormalizedError;

/**
 * The small guarded call: runs `work` and returns `[data, error]`. A throw or rejection gives `CORE.UNKNOWN` (or the
 * `definition` you name) with the thrown value's type and `code` only; a fired signal gives `CORE.CANCELLED`; a passed
 * timeout gives `CORE.TIMEOUT`. It never throws and the promise never rejects. Work that returns no promise, with no
 * `signal` and no `timeoutMs`, stays synchronous. It loads no normalizer, so it is safe for a browser bundle.
 *
 * @param work - The function to run. It receives a `signal` that fires on cancellation or timeout.
 * @param options - The options of `fail`, a `signal`, `timeoutMs` and `definition`.
 * @returns The result pair, or a promise of it when `work` is async or a signal or time limit is given.
 * @remarks Runtimes: any runtime with ES2020. `setTimeout` is read only when `timeoutMs` is set.
 * @example
 * ```ts
 * import { guard } from "@maverickcer/error-cap/result"
 *
 * const [value, error] = await guard(async ({ signal }) => fetchValue(signal), { timeoutMs: 5000 })
 * ```
 */
export declare function guard<T>(work: (context: GuardContext) => PromiseLike<T>, options?: GuardOptions): Promise<Result<T>>;

export declare function guard<T>(work: () => T extends PromiseLike<unknown> ? never : T, options?: FailOptions & {
    readonly definition?: ErrorDefinition;
}): Result<T>;

export declare function guard<T>(work: (context: GuardContext) => T | PromiseLike<T>, options?: GuardOptions): Promise<Result<T>>;

/** What `work` receives. */
declare interface GuardContext {
    readonly signal?: AbortSignalLike;
}

/** Options for {@link guard}: the options of {@link fail}, a signal, a time limit and the code a throw gets. */
export declare type GuardOptions = FailOptions & {
    /**
     * Stops waiting with `CORE.CANCELLED` when it fires.
     * @defaultValue undefined, so there is no cancellation.
     */
    readonly signal?: AbortSignalLike;
    /**
     * Stops waiting with `CORE.TIMEOUT` after this many milliseconds; negative counts as 0; above 2,147,483,647 sets no timer.
     * @defaultValue undefined, so there is no timeout.
     */
    readonly timeoutMs?: number;
    /**
     * The definition a throw or rejection gets, such as a package's own `STORE_FAILED`. The thrown value's type name and
     * `code` go to the diagnostics, never its text.
     * @defaultValue `CORE.UNKNOWN`
     */
    readonly definition?: ErrorDefinition;
};

/**
 * True when `value` carries the code of `definition`, as `identity.code` or as a plain `code` (its alias counts). It
 * reads a thrown value, so a `catch` clause needs no cast, and it accepts a class released before the code scheme.
 *
 * @param value - Anything.
 * @param definition - The definition to compare.
 * @returns True for a match. It never throws.
 * @remarks Runtimes: any runtime with ES2020, no Node or DOM APIs.
 * @example
 * ```ts
 * try {
 *   run()
 * } catch (thrown) {
 *   if (hasCode(thrown, notReady)) return
 * }
 * ```
 */
export declare function hasCode(value: unknown, definition: ErrorDefinition): value is CodeCarrier | NormalizedError;

/**
 * The failure pair for a defect in a package itself: a state its own code rules out.
 *
 * @param thrown - What was caught, if anything. It becomes the cause.
 * @returns A frozen `[undefined, error]` with the code `CORE.INTERNAL_DEFECT`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { internalDefect } from "@maverickcer/error-cap"
 *
 * const [, error] = internalDefect()
 * ```
 */
export declare function internalDefect(thrown?: unknown, options?: FailOptions): readonly [data: undefined, error: NormalizedError<"CORE.INTERNAL_DEFECT">];

/**
 * The failure pair for a call that got input it cannot use: `CORE.INVALID_INPUT`, with the parameter name and what
 * was expected in the server-side metadata and the fix.
 *
 * @param parameter - The name of the parameter that was wrong, for example `"options.signal"`.
 * @param expected - What it should have been, for example `"an AbortSignal"`.
 * @param options - The same options as {@link fail}.
 * @returns A frozen `[undefined, error]` with the code `CORE.INVALID_INPUT`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { invalidInput } from "@maverickcer/error-cap"
 *
 * const [, error] = invalidInput("limit", "a positive integer")
 * ```
 */
export declare function invalidInput(parameter: string, expected: string, options?: FailOptions): readonly [data: undefined, error: NormalizedError<"CORE.INVALID_INPUT">];

/**
 * True when the error carries the identity of any of `definitions`. Narrows the error's code.
 * @param error - The error from a result, or undefined.
 * @param definitions - The definitions to compare, each by code and version.
 * @returns True when one matches, false for undefined or no match.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * if (isAnyError(error, [notFound, gone])) return null
 * ```
 */
export declare function isAnyError<D extends ErrorDefinition>(error: NormalizedError | undefined, definitions: readonly D[]): error is NormalizedError<D["identity"]["code"]>;

/** True only for an error this library built. */
export declare function isBuiltError(value: unknown): value is NormalizedError;

/**
 * Tells whether a result is a failure.
 *
 * @param result - A `Result`.
 * @returns True when the error half is set. False for anything that is not a pair.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { internalDefect, isErr } from "@maverickcer/error-cap"
 *
 * isErr(internalDefect()) // true
 * ```
 */
export declare function isErr<T, E>(result: Result<T, E>): result is readonly [data: undefined, error: E];

/**
 * True when `error` carries the identity of `definition`. Narrows the error's code.
 * @param error - The error from a result, or undefined.
 * @param definition - The definition to compare. Code and version must both match.
 * @returns True for a match, false for undefined or another identity.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * const [order, error] = await tryCatch(() => loadOrder(id), { definitions: [notFound] })
 * if (isError(error, notFound)) return null
 * ```
 */
export declare function isError<D extends ErrorDefinition>(error: NormalizedError | undefined, definition: D): error is NormalizedError<D["identity"]["code"]>;

/**
 * Tells whether `code` is a well-formed error code, `NAMESPACE.CODE`.
 *
 * @param code - Anything.
 * @param namespaces - When given, the namespace must be one of these.
 * @returns True for a well-formed code. It does not say that a definition exists.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { isErrorCode } from "@maverickcer/error-cap"
 *
 * isErrorCode("APP.MISSING") // true
 * ```
 * @defaultValue namespaces undefined, so any namespace is accepted.
 */
export declare function isErrorCode(code: unknown, namespaces?: readonly string[]): code is `${string}.${string}`;

/**
 * True for a definition made by `defineError` in any copy of this package: the mark and the shape every definition
 * has. A plain object or a spread copy has no mark.
 */
export declare function isErrorDefinition(value: unknown): value is ErrorDefinition;

/**
 * True for something with the identity, public block and causes every normalized error has. A shape test, not a
 * trust test. It reads own data properties only, so no getter runs.
 */
export declare function isNormalizedError(value: unknown): value is NormalizedError;

/**
 * Tells whether a result is a success.
 *
 * @param result - A `Result`.
 * @returns True when the error half is `undefined`. False for anything that is not a pair.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { isOk, ok } from "@maverickcer/error-cap"
 *
 * isOk(ok(1)) // true
 * ```
 */
export declare function isOk<T, E>(result: Result<T, E>): result is readonly [data: T, error: undefined];

/** A JSON-safe value. */
export declare type JsonValue = null | boolean | number | string | readonly JsonValue[] | {
    readonly [key: string]: JsonValue;
};

/**
 * Runs `ok` or `err` for a result.
 *
 * @param result - A result pair.
 * @param handlers - What to run for each half. A handler that throws gives `CORE.CALLBACK_FAILED`.
 * @returns A success pair of what the handler returned. A thing that is not a pair gives `CORE.INVALID_INPUT`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { match, ok } from "@maverickcer/error-cap"
 *
 * const [text] = match(ok(2), { ok: (n) => `n=${n}`, err: () => "failed" })
 * ```
 */
export declare function match<const R extends Result<unknown, NormalizedError>, A, B>(result: R, handlers: {
    readonly ok: (data: OkOf<R>) => A;
    readonly err: (error: ErrOf<R>) => B;
}): Result<A | B, NormalizedError<"CORE.INVALID_INPUT" | "CORE.CALLBACK_FAILED">>;

/** Any thrown value in one predictable shape, with public and diagnostic data kept apart. */
export declare interface NormalizedError<C extends string = string> {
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
 * Cleans the base URL of your error pages: an absolute `http` or `https` URL with no query, fragment or
 * credentials. Trailing slashes are dropped.
 *
 * @param base - The URL text.
 * @returns The cleaned URL, or `CORE.INVALID_INPUT` (`CORE.UNSUPPORTED_RUNTIME` without `URL`). The error
 * never repeats the input.
 * @remarks Runtimes: any runtime with ES2022 and `URL`.
 * @example
 * ```ts
 * import { normalizeErrorsBaseUrl } from "@maverickcer/error-cap"
 *
 * declare const errorPages: string // the address of your error pages
 *
 * const [base] = normalizeErrorsBaseUrl(errorPages)
 * ```
 */
export declare function normalizeErrorsBaseUrl(base: string): Result<string>;

/**
 * Builds a success pair.
 *
 * @param data - The success value. Any value, including `undefined`; it is neither copied nor read.
 * @returns A frozen `[data, undefined]`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { ok } from "@maverickcer/error-cap"
 *
 * const [data] = ok(42)
 * ```
 */
export declare function ok<T>(data: T): readonly [data: T, error: undefined];

/** The data type of a success pair. */
export declare type OkOf<R> = R extends readonly [data: infer T, error: undefined] ? T : never;

/**
 * What a definition declares for one public parameter. A value that does not fit is left out of the public data; it is
 * never published as another type.
 */
export declare type ParameterSpec = {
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
export declare type ParameterValue = boolean | number | string;

/** The problem codes a field may carry. Each has the message id `validation.<code>`. */
export declare const PROBLEM_CODES: readonly ["invalid", "required", "taken", "mismatch", "string", "number", "integer", "boolean", "date", "array", "object", "literal", "picklist", "email", "url", "uuid", "non_empty", "min_length", "max_length", "length", "min_value", "max_value", "gt_value", "lt_value", "value", "regex", "starts_with", "ends_with", "includes", "check"];

/** One of {@link PROBLEM_CODES}. */
export declare type ProblemCode = (typeof PROBLEM_CODES)[number];

/** The part of an error that is safe to send to a client. */
export declare interface PublicErrorData {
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
export declare interface PublicFieldProblem {
    /** Identifier segments and array indexes, outermost first. Any other segment is `"?"`. */
    readonly path: readonly (string | number)[];
    /** What is wrong with the field. */
    readonly code: ProblemCode;
}

/**
 * Rebuilds an error that was stored or sent as JSON, or a thrown class that carries only a `code`, so a mapper will
 * publish it. All text comes from the local definition that matches `identity.code` or `code` (an alias works). A
 * parameter is kept only when the definition declares it and the value fits, field problems keep identifier path
 * segments and listed codes, and every message and other member is dropped. Anything else gives `CORE.UNKNOWN`, with the code in `diagnostics.originalCode` when it has the shape of one.
 *
 * @param value - A stored error, an error read from JSON, or a thrown class instance.
 * @param sources - The definitions or catalogs that may match. The `CORE` definitions always do.
 * @returns A built error. It never throws.
 * @remarks Runtimes: any runtime with ES2020, no Node or DOM APIs.
 * @example
 * ```ts
 * import { rebuildError } from "@maverickcer/error-cap/result"
 *
 * const error = rebuildError({ code: "CORE.TIMEOUT" })
 * ```
 */
export declare function rebuildError(value: unknown, sources?: readonly DefinitionSource[]): NormalizedError;

/** A validated, frozen redaction policy from `createRedactionPolicy`. Pass it to serialization and snippet functions. */
export declare interface RedactionPolicy {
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
export declare interface RedactionPolicyOptions {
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

/**
 * Merges overrides onto the defaults. Throws TypeError for any value that is not a positive safe integer.
 *
 * @param overrides - The limits to change; leave a key out or `undefined` to keep its default.
 * @returns A frozen set of limits; the defaults themselves when `overrides` is undefined.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError for an unknown key.
 * @example
 * ```ts
 * import { resolveLimits } from "@maverickcer/error-cap"
 *
 * const limits = resolveLimits({ maxCauseDepth: 10 })
 * ```
 */
export declare function resolveLimits(overrides?: Partial<ResourceLimits>): ResourceLimits;

/** Hard bounds on the work error-cap does for one error. Anything cut is recorded in `truncated`. */
export declare interface ResourceLimits {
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

/** `[data, undefined]` on success, `[undefined, error]` on failure. Check `error`, never `data`. */
export declare type Result<T, E = NormalizedError> = readonly [data: T, error: undefined] | readonly [data: undefined, error: E];

/** Whether trying the same call again can succeed. `"unknown"` means the source did not say. */
export declare type Retryability = true | false | "unknown";

/** Advice about retrying, from the error source. */
export declare interface RetryMetadata {
    /** Whether a retry can succeed. */
    readonly retryable: Retryability;
    /** Milliseconds to wait before retrying, when the source gave a delay. */
    readonly retryAfterMs?: number;
    /** Why the error is or is not retryable, in plain words. */
    readonly reason?: string;
}

/** Source text around the origin: up to 100 characters on each side, and the exact character that triggered the error. */
export declare interface SourceSnippet {
    /** Up to 100 characters before the failing character. */
    readonly before: string;
    /** The exact character at the failing line and column. */
    readonly at: string;
    /** Up to 100 characters after it. */
    readonly after: string;
}

/** A stretch of the original text to replace, as `[start, end)` offsets. */
declare type Span = readonly [start: number, end: number];

/** Every troubleshooting action, for validation and for building menus. */
export declare const TROUBLESHOOTING_ACTIONS: readonly TroubleshootingAction[];

/** What the reader can do about an error. */
export declare type TroubleshootingAction = "retry" | "retry-later" | "wait" | "fix-input" | "check-connection" | "sign-in" | "use-another-method" | "contact-support";

/** Plain-language help for the reader: an id for translation and the kind of action it asks for. */
export declare interface TroubleshootingData {
    /** The message id of the help text, so it can be translated like any other message. */
    readonly id: string;
    /** The kind of step the reader should take. */
    readonly action: TroubleshootingAction;
}

/** What the reader can do, in plain words. */
declare interface TroubleshootingInput {
    /** The default-language advice. */
    readonly text: string;
    /** The kind of next step, so a client can offer a matching button. */
    readonly action: TroubleshootingAction;
    /**
     * The i18n key for `text`.
     * @defaultValue `<messageId>.troubleshooting`
     */
    readonly id?: string;
}

/** Why part of an error was dropped. */
export declare type TruncationKind = "cause-depth" | "circular" | "aggregate-count" | "error-count" | "string-length" | "incomplete-scan" | "metadata-entries" | "property-limit" | "traversal-depth" | "inspection-failed" | "parser-failed" | "parser-limit" | "redaction-failed" | "unsafe-key" | "validation-issues" | "output-size";

/** Records that information was dropped, so a truncated tree is never mistaken for a complete one. */
export declare interface TruncationRecord {
    /** The reason it was dropped. */
    readonly kind: TruncationKind;
    /** The path of the dropped part. */
    readonly where?: string;
    /** How many items were dropped, when counted. */
    readonly omitted?: number;
}

/**
 * The data of a success, or `fallback` for a failure.
 *
 * @param result - A `Result`.
 * @param fallback - What to give when there is no data.
 * @returns The data or the fallback.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { internalDefect, unwrapOr } from "@maverickcer/error-cap"
 *
 * unwrapOr(internalDefect(), 0) // 0
 * ```
 */
export declare function unwrapOr<T, E, F>(result: Result<T, E>, fallback: F): T | F;

export { }
