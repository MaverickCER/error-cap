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

/**
 * Builds the default-language catalog for a set of definitions: message text and troubleshooting text, keyed by id.
 * Hand it to translators as the source to copy from.
 *
 * @param sources - The definitions or catalogs to read.
 * @param locale - The language tag the texts are written in.
 * @returns A catalog mapping each message id and troubleshooting id to its text in `locale`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `locale` is not a language tag.
 * @example
 * ```ts
 * import { buildDefaultCatalog, defineError } from "@maverickcer/error-cap"
 *
 * const orderMissing = defineError({
 namespace: "ORDERS",
 code: "NOT_FOUND",
 category: "not-found",
 publicMessage: "We could not find that order.",
 })
 * const catalog = buildDefaultCatalog([orderMissing], "en")
 * ```
 */
export declare function buildDefaultCatalog(sources: readonly DefinitionSource[], locale?: string): MessageCatalog;

/** Input for `createCancellationParser`. */
export declare interface CancellationParserOptions {
    /** The parser id; unique within a registry, lower-case, for example `app-cancel`. */
    readonly id: string;
    /**
     * Higher runs first.
     * @defaultValue 0
     */
    readonly priority?: number;
    /** Explicit structured evidence that this value is a cancellation. Never match on message text. */
    readonly isCancellation: (input: unknown, context: ParserContext) => boolean;
}

/**
 * Builds the default-language catalog from a published report, so an app can translate a package's errors without
 * importing the package.
 *
 * @param report - The report to read.
 * @param locale - The language tag the report's texts are written in.
 * @returns A catalog mapping each message id and troubleshooting id to its text in `locale`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `locale` is not a language tag.
 * @example
 * ```ts
 * import { catalogFromReport, createErrorReport } from "@maverickcer/error-cap"
 *
 * const report = createErrorReport({ package: "orders", sources: [] })
 * const catalog = catalogFromReport(report, "en")
 * ```
 */
export declare function catalogFromReport(report: ErrorReport, locale?: string): MessageCatalog;

/** One gap or mistake that `verifyCatalog` found in a message catalog. */
export declare interface CatalogProblem {
    /** What is wrong with the id. */
    readonly kind: "missing-developer-fix" | "missing-translation" | "missing-default" | "undeclared-placeholder" | "unknown-id" | "duplicate-id";
    /** The message id or troubleshooting id the problem concerns. */
    readonly messageId: string;
    /** The language tag the problem concerns, when it is about one language. */
    readonly locale?: string;
    /** Extra detail: the placeholder name, or the two codes that share an id. */
    readonly detail?: string;
}

/** What a browser or mobile client receives. It never holds the real message, the stack or any diagnostic data. */
export declare interface ClientError {
    /** The error's identity code, for example `ORDERS.NOT_FOUND`. */
    readonly code: string;
    /** The error's category, for example `not-found`. */
    readonly category: string;
    /** Localized text when the server has a message map; otherwise the default-language text. */
    readonly message: string;
    /** Present when the client should translate: no server map, or `keepMessageId`. */
    readonly messageId?: string;
    /** The declared parameters, when the error has any. */
    readonly parameters?: Readonly<Record<string, ParameterValue>>;
    /** What the reader can do. Present when the error has troubleshooting. */
    readonly troubleshooting?: {
        /** The next step, for example `fix-input`. */
        readonly action: TroubleshootingAction;
        /** The troubleshooting message id. Sent under the same rule as `messageId`. */
        readonly id?: string;
        /** Localized help text. Present only when the server resolved it. */
        readonly text?: string;
    };
    /** Failing field paths, so the client can show a message by each field and a summary. */
    readonly fields?: readonly FieldProblem[] | undefined;
    /** Whether and when to retry. The reason stays on the server. */
    readonly retry: RetryMetadata;
    /**
     * The error's correlation id, at most 128 characters, so a user can quote it to support. Present when the error's
     * context has one.
     */
    readonly correlationId?: string;
}

/** Options for {@link toClientError}. The locale and value fields come from {@link ResolveRequest}. */
export declare interface ClientErrorOptions extends ResolveRequest {
    /**
     * The server's message map. With it the text is localized here and the message id is left out (the text replaces
     * it); without it the client gets the id to translate itself.
     * @defaultValue undefined, so the client gets `messageId` and the default-language message.
     */
    readonly resolver?: MessageResolver;
    /**
     * Send the id even when the server localized the text.
     * @defaultValue false
     */
    readonly keepMessageId?: boolean;
}

/** What a thrown class that carries a plain `code` looks like. */
declare interface CodeCarrier {
    /** The code it carries. */
    readonly code: string;
}

/** The `NAMESPACE.CODE` string of one error definition, or `never` for anything else. */
export declare type CodeOfDefinition<D> = D extends ErrorDefinition<infer N, infer C> ? `${N}.${C}` : never;

/** The codes a parser registry can produce, taken from the parsers it holds. */
export declare type CodeOfParsers<P> = P extends ParserRegistry ? string : P extends readonly (infer Q)[] ? Q extends ErrorParser<infer D> ? ErrorDefinition extends D ? string : CodeOfDefinition<D> : string : never;

/** The codes of one definition source: a single definition or every definition in a catalog. */
export declare type CodeOfSource<S> = S extends ErrorCatalog<string, infer E> ? CodeOfDefinition<E[keyof E]> : CodeOfDefinition<S>;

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

/**
 * How `mergeContext` treats a key that already holds a different value. `keep` leaves the existing value, `replace`
 * takes the new one and `throw` raises an error.
 */
export declare type ContextConflict = "keep" | "replace" | "throw";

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
 * Builds a parser that maps your own cancellation evidence (for example a DOMException check) to CORE.CANCELLED.
 * Add it to a normalizer's `parsers`.
 *
 * @param options - The parser id, an optional priority and the evidence check.
 * @returns A parser that matches when `isCancellation` returns true and always yields CORE.CANCELLED.
 * @throws TypeError when the options or `isCancellation` are missing.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { createCancellationParser, createNormalizer } from "@maverickcer/error-cap"
 *
 * const parser = createCancellationParser({
 *   id: "app-cancel",
 *   isCancellation: (input) => input instanceof Error && input.name === "AbortError",
 * })
 * const normalizer = createNormalizer({ parsers: [parser] })
 * ```
 */
export declare function createCancellationParser(options: CancellationParserOptions): ErrorParser;

/**
 * Lists every error a package declares. The output has no timestamps and is sorted by code and version, so
 * regenerating it gives the same bytes. Commit it and compare with `reportDrift`.
 *
 * @param options - The package name, optional version, the definition sources and whether to omit CORE errors.
 * @returns A frozen report with one entry per definition.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws when two sources declare the same code and version.
 * @example
 * ```ts
 * import { createErrorReport, defineError } from "@maverickcer/error-cap"
 *
 * const orderMissing = defineError({
 namespace: "ORDERS",
 code: "NOT_FOUND",
 category: "not-found",
 publicMessage: "We could not find that order.",
 })
 * const report = createErrorReport({ package: "orders", sources: [orderMissing] })
 * console.log(report.errors.map((e) => e.code))
 * ```
 */
export declare function createErrorReport(options: ErrorReportOptions): ErrorReport;

/**
 * An in-memory list of errors grouped by fingerprint, for a dev panel or dashboard. It sends nothing anywhere and
 * keeps nothing across restarts; production counting belongs to your log backend. Group by `fingerprint`, filter by
 * `level` and `groups`.
 *
 * @param options - The entry limit and an optional clock.
 * @returns A store; pass its `onNormalized` to a normalizer's hooks.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `maxEntries` is not a positive safe integer. A listener that throws is ignored.
 * @example
 * ```ts
 * import { createErrorStore, createNormalizer } from "@maverickcer/error-cap"
 *
 * const store = createErrorStore({ maxEntries: 100, now: () => Date.now() })
 * const normalizer = createNormalizer({ hooks: { onNormalized: store.onNormalized } })
 * normalizer.normalize(new Error("boom"))
 * const rows = store.entries({ minLevel: "error" })
 * ```
 */
export declare function createErrorStore(options?: ErrorStoreOptions): ErrorStore;

/**
 * Builds a {@link MessageResolver} from a catalog, a default locale and optional definitions. Text comes from the
 * best matching locale, then the default locale, then a definition's English text.
 * @param options - The catalog, the default locale and optional fallbacks, definitions and formatter.
 * @returns A resolver. It holds a copy of the catalog taken when it is created.
 * @throws TypeError When `defaultLocale` is not a language tag.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { createMessageResolver, fromLocaleMaps } from "@maverickcer/error-cap"
 *
 * const resolver = createMessageResolver({
 *   messages: fromLocaleMaps({ en: { "orders.not_found": "No order {id}." } }),
 *   defaultLocale: "en",
 * })
 * resolver.text("orders.not_found", { values: { id: 7 } })?.text // "No order 7."
 * ```
 */
export declare function createMessageResolver(options: MessageResolverOptions): MessageResolver;

/**
 * Creates a reusable normalizer with fixed limits, definitions, parsers and redaction.
 * Throws `TypeError` for invalid limits or groups. Build one at startup and reuse it.
 * @param options - Normalizer options.
 * @returns A normalizer whose `normalize` method never throws for any input.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { createNormalizer } from "@maverickcer/error-cap"
 *
 * const normalizer = createNormalizer({ includeStack: false })
 * const error = normalizer.normalize(new Error("boom"))
 * error.identity.code // "CORE.UNKNOWN"
 * ```
 */
export declare function createNormalizer(options?: NormalizeOptions): Normalizer;

/**
 * Creates an empty parser registry, or one that starts with the given parsers.
 * Pass the result to `createNormalizer` to share one parser set across normalizers.
 * @param initial - Parsers to register first. Throws `TypeError` if any is invalid.
 * @returns A new registry that holds only these parsers.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { createParserRegistry, coreErrors, type ErrorParser } from "@maverickcer/error-cap"
 *
 * const parser: ErrorParser = {
 *   id: "my-app.timeout",
 *   priority: 10,
 *   match: (input) => input instanceof RangeError,
 *   parse: () => ({ definition: coreErrors.TIMEOUT }),
 * }
 * const registry = createParserRegistry([parser])
 * registry.has("my-app.timeout") // true
 * ```
 */
export declare function createParserRegistry(initial?: readonly ErrorParser[]): ParserRegistry;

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

/** Looks up registered definitions by code, alias and version. Each normalizer owns one, and it always includes the `CORE` definitions. */
export declare class DefinitionRegistry {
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

/**
 * Rebuilds definitions from a published report, so an app can recognize a package's errors without importing the
 * package. The result goes to a normalizer's `definitions` option.
 *
 * @param report - The report to read.
 * @returns One definition per entry, in report order.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws when an entry is not a valid definition.
 * @example
 * ```ts
 * import { createErrorReport, createNormalizer, definitionsFromReport } from "@maverickcer/error-cap"
 *
 * const report = createErrorReport({ package: "orders", sources: [] })
 * const normalizer = createNormalizer({ definitions: definitionsFromReport(report) })
 * ```
 */
export declare function definitionsFromReport(report: ErrorReport): readonly ErrorDefinition[];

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

/**
 * Reads an untrusted payload, from an object or a JSON string. It never throws. A failure comes back as `ok: false`
 * with a valid error that describes it and does not include the rejected payload.
 *
 * @param input - The parsed object or the JSON text.
 * @param options - Whether to keep diagnostics, the limits and the redaction policy.
 * @returns `{ ok: true, error }` with the rebuilt error, or `{ ok: false, reason, error }`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { deserializeError, normalizeError, stringifyError } from "@maverickcer/error-cap"
 *
 * const result = deserializeError(stringifyError(normalizeError(new Error("boom"))))
 * if (result.ok) console.log(result.error.identity.code)
 * ```
 * @defaultValue options `{}`, so diagnostics are left out.
 */
export declare function deserializeError(input: unknown, options?: DeserializeOptions): DeserializeResult;

/** Options for `deserializeError`. They are the same as the serialization options. */
export declare type DeserializeOptions = SerializeOptions;

/** What `deserializeError` returns. Check `ok` first. A failure still carries a valid `error`. */
export declare type DeserializeResult = {
    /** True when the payload was read. */
    readonly ok: true;
    /** The rebuilt, redacted error. */
    readonly error: NormalizedError;
} | {
    /** False when the payload was rejected. */
    readonly ok: false;
    /** Why it was rejected: a schema version this build cannot read, a malformed shape, a payload over `maxSerializedBytes`, or text that is not JSON. */
    readonly reason: "unsupported-version" | "invalid" | "too-large" | "invalid-json";
    /** A valid error describing the failure. The rejected payload is not included. */
    readonly error: NormalizedError;
};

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

/** How much a normalizer keeps of what was thrown. */
export declare type DiagnosticsMode = "full" | "authored" | "off";

declare type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * Returns a copy of `error` with extra trusted context. Identity, category, retry and causes are untouched, and the
 * original object is not mutated. Values pass through the same redaction as everything else.
 *
 * @param error - The normalized error to copy.
 * @param context - The extra context: known string fields and an ISO 8601 timestamp (a time of day needs `Z` or an offset).
 * @param options - The conflict rule, limits and redaction.
 * @returns A frozen copy of `error` with the merged context.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `context` has an unknown key, a non-string value or a bad timestamp.
 * @example
 * ```ts
 * import { enrichError, normalizeError } from "@maverickcer/error-cap"
 *
 * const error = normalizeError(new Error("boom"))
 * const enriched = enrichError(error, { requestId: "req-42", operation: "checkout" })
 * ```
 */
export declare function enrichError(error: NormalizedError, context: ErrorContext, options?: EnrichOptions): NormalizedError;

/** Input for `enrichError`. */
export declare interface EnrichOptions {
    /**
     * What to do when a key already holds a different value.
     * @defaultValue "keep", so the existing trusted value wins.
     */
    readonly conflict?: ContextConflict;
    /**
     * Overrides for the resource limits applied to the new context values.
     * @defaultValue DEFAULT_LIMITS
     */
    readonly limits?: Partial<ResourceLimits>;
    /**
     * Redaction applied to the new context values.
     * @defaultValue DEFAULT_REDACTION
     */
    readonly redaction?: RedactionPolicy;
}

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

/**
 * The codes an error from `tryCatch` can carry, from the options: always the unknown, cancelled and invalid-input
 * cores; the timeout and runtime cores when `timeoutMs` is set; plus every registered definition and every definition
 * a parser declares in `produces`. A parser without `produces`, or a registry, widens it to `string`.
 */
export declare type ErrorCodesOf<O> = `CORE.${keyof typeof coreErrors & string}` | (O extends {
    /** Set when the options include a timeout. */
    readonly timeoutMs: number;
} ? "CORE.TIMEOUT" | "CORE.UNSUPPORTED_RUNTIME" : never) | (O extends {
    /** The definitions or catalogs whose codes can appear. */
    readonly definitions: readonly (infer S)[];
} ? CodeOfSource<S> : never) | (O extends {
    /** The parsers, or a registry, whose declared codes can appear. */
    readonly parsers: infer P;
} ? CodeOfParsers<P> : never);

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

/** Narrows `entries` to the errors you want. Every field you set must match. */
export declare interface ErrorFilter {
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
 * Recognizes one kind of thrown value and maps it to a definition.
 * Register parsers with `createParserRegistry` or the `parsers` option of `createNormalizer`.
 * A parser that throws or returns invalid output is skipped, and the next one runs.
 */
export declare interface ErrorParser<D extends ErrorDefinition = ErrorDefinition> {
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

/** The list of every error one package declares, in a form you can commit, diff and publish. */
export declare interface ErrorReport {
    /** The package name the errors belong to. */
    readonly package: string;
    /** The package version, when the report was given one. */
    readonly version?: string;
    /** The errors, sorted by code and then version. */
    readonly errors: readonly ErrorReportEntry[];
}

/** One error in a published report: the definition fields a reader, a translator or a CI check needs. */
export declare interface ErrorReportEntry {
    /** The error code, namespace and code joined by a dot, for example `ORDERS.NOT_FOUND`. */
    readonly code: string;
    /** The definition version; a changed meaning gets a new version. */
    readonly version: number;
    /** The error category, for example `not-found`. */
    readonly category: string;
    /** The key translators use to find the message text. */
    readonly messageId: string;
    /** A short stable name for the error, when the definition has one. */
    readonly alias?: string;
    /** The log level of the definition. */
    readonly level: string;
    /** Dashboard groups, formatted `package` or `package:feature`. */
    readonly groups: readonly string[];
    /** The public message in the default language. */
    readonly message: string;
    /** What the reader can do next, or null when the definition gives no advice. */
    readonly troubleshooting: {
        /** The key translators use to find the troubleshooting text. */
        readonly id: string;
        /** The kind of step the reader takes. */
        readonly action: TroubleshootingAction;
        /** The troubleshooting text in the default language. */
        readonly text: string;
    } | null;
    /** True when the reader can fix it themselves, for example by correcting a field. */
    readonly userFixable: boolean;
    /** Whether and how a caller may retry. */
    readonly retry: RetryMetadata;
    /** The declared public parameters. Their names are the placeholders the message texts may use. */
    readonly parameters: Readonly<Record<string, ParameterSpec>>;
    /** Where the error may be shown. */
    readonly surfaces: readonly string[];
    /** The team or person who owns the error, when set. */
    readonly owner?: string;
    /** A note on when the error happens, when set. */
    readonly context?: string;
    /** What a developer does to fix it; server side only. */
    readonly developerFix?: string;
    /** The template for `diagnostics.message`. */
    readonly developerMessage?: string;
    /** `"maintainer"` for an error that publishes no values. Absent for a user error. */
    readonly audience?: "maintainer";
    /** A page title. */
    readonly title?: string;
    /** A one-paragraph summary. */
    readonly summary?: string;
    /** The first package version that emits the error. */
    readonly since?: string;
    /** The HTTP status the owner suggests. */
    readonly httpStatus?: number;
    /** A link to the documentation for this error, when set. */
    readonly docs?: string;
    /** Present when the definition is deprecated. */
    readonly deprecated?: DeprecationInfo;
    /** When set, only these diagnostic metadata keys are kept. */
    readonly diagnosticMetadataKeys?: readonly string[];
}

/** Input for `createErrorReport`. */
export declare interface ErrorReportOptions {
    /** The package name written into the report. */
    readonly package: string;
    /**
     * The package version written into the report.
     * @defaultValue undefined, so the report has no version field.
     */
    readonly version?: string;
    /** The definitions or catalogs to list. Two definitions with the same code and version throw. */
    readonly sources: readonly DefinitionSource[];
    /**
     * Leave out the CORE errors every normalizer knows.
     * @defaultValue false
     */
    readonly omitCore?: boolean;
}

/** Input for {@link planErrorReport}. */
export declare interface ErrorReportPlanInput {
    /** The package name. */
    readonly package: string;
    /**
     * The package version.
     * @defaultValue undefined, so the documents name no version.
     */
    readonly version?: string;
    /** The definitions or catalogs to document. The `CORE` definitions are always included. */
    readonly sources: readonly DefinitionSource[];
    /**
     * The address of the folder the generated pages are published to. A page links its siblings by it.
     * @defaultValue undefined, so pages link by relative file name.
     */
    readonly baseUrl?: string;
}

/** An in-memory list of errors grouped by fingerprint, made by `createErrorStore`. */
export declare interface ErrorStore {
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

/** Input for `createErrorStore`. */
export declare interface ErrorStoreOptions {
    /**
     * Most distinct fingerprints kept; the least recently seen is dropped first.
     * @defaultValue 200
     */
    readonly maxEntries?: number;
    /**
     * A clock, for first and last seen. error-cap never reads the time itself.
     * @defaultValue undefined, so entries have no `firstSeen` or `lastSeen`.
     */
    readonly now?: () => number;
}

/**
 * Cuts the source text around one position, so a developer sees exactly what ran. Secrets in the text are redacted.
 * The character at the position is in `at`, unless it is part of something redacted.
 *
 * @param source - The full text of the file named by the origin.
 * @param line - The 1-based line, as in a stack frame.
 * @param column - The 1-based column, as in a stack frame.
 * @param policy - Redaction applied to the text before and after the position.
 * @param radius - Characters kept on each side of the position.
 * @returns The frozen snippet with `before`, `at` and `after`. Undefined when the position is not a safe integer of 1 or more, or lies outside the text.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { extractSnippet, renderSnippet } from "@maverickcer/error-cap"
 *
 * const snippet = extractSnippet("const a = 1\nthrow new Error(x)", 2, 7)
 * if (snippet !== undefined) console.log(renderSnippet(snippet))
 * ```
 * @defaultValue policy The baseline policy, with no custom rules.
 * @defaultValue radius 100, the value of `SNIPPET_RADIUS`.
 */
export declare function extractSnippet(source: string, line: number, column: number, policy?: RedactionPolicy, radius?: number): SourceSnippet | undefined;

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
 * `{ "address.0.street": "Enter a street" }`: field messages by dotted path, for `setCustomValidity` or an error summary.
 * The first message for a path wins. Fields without a message or a path are skipped.
 * @param fields - The `fields` of a {@link ResolvedMessage}, or undefined.
 * @returns Messages by dotted path. Empty when there is nothing to show.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * const resolved = resolver.resolve(error, { locales: ["fr"] })
 * const byField = fieldMessageMap(resolved.fields)
 * ```
 */
export declare function fieldMessageMap(fields: readonly FieldProblem[] | undefined): Readonly<Record<string, string>>;

/** One failing field: where it is, what is wrong and its message id. */
export declare interface FieldProblem extends PublicFieldProblem {
    /** `validation.<code>`, the key translators use for this problem. */
    readonly messageId: string;
    /** The interpolated text. Set only by {@link MessageResolver.resolve}, and only when text for `messageId` exists. */
    readonly message?: string;
}

/**
 * The failing fields of a validation error: paths, codes and message ids, with no translation.
 * @param error - A normalized error whose public data holds `fields`.
 * @returns One problem per field, or undefined when the error has none.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * const problems = fieldProblems(error)
 * problems?.map((p) => p.path.join("."))
 * ```
 */
export declare function fieldProblems(error: NormalizedError): readonly FieldProblem[] | undefined;

/**
 * Builds a stable key for grouping the same problem in logs and dashboards. The message is never used, since it varies.
 * The key is the code and version. It adds the source around the origin when known, which survives line shifts. Without
 * a snippet it adds the file name and function. For `CORE.UNKNOWN` it adds the error name (or thrown class) and original code, so unknown errors do not collapse into one.
 *
 * @param error - The normalized error.
 * @returns The parts joined with `|`, such as `CORE.UNKNOWN@1|TypeError`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { fingerprintOf, normalizeError } from "@maverickcer/error-cap"
 *
 * const key = fingerprintOf(normalizeError(new Error("boom")))
 * ```
 */
export declare function fingerprintOf(error: NormalizedError): string;

/**
 * Turns `{ en: { id: text }, fr: { id: text } }` (the layout most i18n tools use) into a {@link MessageCatalog}.
 * The id `__proto__` is skipped.
 * @param maps - Message text by locale, then by message id.
 * @returns A catalog keyed by message id, then by locale, ready for {@link createMessageResolver}.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { fromLocaleMaps } from "@maverickcer/error-cap"
 *
 * const catalog = fromLocaleMaps({
 *   en: { "orders.not_found": "We could not find that order." },
 *   fr: { "orders.not_found": "Nous n'avons pas trouvé cette commande." },
 * })
 * catalog["orders.not_found"]?.["fr"] // "Nous n'avons pas trouvé cette commande."
 * ```
 */
export declare function fromLocaleMaps(maps: Readonly<Record<string, Readonly<Record<string, string>>>>): MessageCatalog;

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
 * How a locale was chosen. `exact` is the requested tag, `fallback` an explicit fallback, `language` a truncated tag
 * and `default` the default locale.
 */
export declare type LocaleMatch = "exact" | "fallback" | "language" | "default";

/**
 * The LogTape method to call: `logger[logLevelOf(error)](message, toLogProperties(error))`. A transport can filter on
 * it, for example to email on `fatal`.
 * @param error - A normalized error.
 * @returns The error's level, from `trace` to `fatal`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * logger[logLevelOf(error)]("Request failed", toLogProperties(error))
 * ```
 */
export declare function logLevelOf(error: NormalizedError): ErrorLevel;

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

/**
 * Picks the locale to use: for each requested tag in order, the tag itself, its explicit fallbacks, then the tag with
 * trailing subtags removed (RFC 4647 lookup); otherwise the default. `supported` keeps its original spelling.
 * @param requested - Preferred tags, best first, for example from {@link parseAcceptLanguage}. Invalid tags are skipped.
 * @param supported - The locales you have text for. The returned locale uses this spelling.
 * @param options - The default locale and optional explicit fallbacks.
 * @returns The chosen locale and how it was chosen.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * matchLocale(["fr-ca", "en"], ["en", "fr"], { defaultLocale: "en" })
 * // { locale: "fr", via: "language" }
 * ```
 */
export declare function matchLocale(requested: readonly string[], supported: readonly string[], options: MatchOptions): {
    /** The chosen locale, spelled as in `supported`, or the default locale. */
    locale: string;
    /** How the locale was chosen. */
    via: LocaleMatch;
};

/** Options for {@link matchLocale}. */
export declare interface MatchOptions {
    /** The locale returned when nothing requested is supported. */
    readonly defaultLocale: string;
    /**
     * Explicit chains that beat truncation, for example `{ "es-mx": ["es-419"] }`. Keys are lower-case.
     * @defaultValue undefined, so only truncation applies.
     */
    readonly fallbacks?: Readonly<Record<string, readonly string[]>>;
}

/**
 * Merges catalogs; later ones win per id and locale. The id `__proto__` is skipped.
 * @param catalogs - The catalogs to merge, in order.
 * @returns A new catalog. The inputs are not changed.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * const all = mergeCatalogs(baseCatalog, { "orders.not_found": { en: "No such order." } })
 * ```
 */
export declare function mergeCatalogs(...catalogs: readonly MessageCatalog[]): MessageCatalog;

/**
 * Combines the reports of several packages into one list for an app. Identical entries, such as the CORE errors every
 * package carries, are kept once. A code and version declared differently, or a message id used by two codes, throws.
 *
 * @param name - The package name written into the merged report.
 * @param reports - The reports to combine.
 * @returns A frozen report sorted by code and version, with no version field.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError on a conflict.
 * @example
 * ```ts
 * import { createErrorReport, mergeReports } from "@maverickcer/error-cap"
 *
 * const orders = createErrorReport({ package: "orders", sources: [] })
 * const billing = createErrorReport({ package: "billing", sources: [] })
 * const all = mergeReports("my-app", orders, billing)
 * ```
 */
export declare function mergeReports(name: string, ...reports: readonly ErrorReport[]): ErrorReport;

/** Text by message id, then by locale: `{ "payment.insufficient_funds": { en: "...", fr: "..." } }`. */
export declare type MessageCatalog = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** Looks up text and builds localized messages for errors. Create one with {@link createMessageResolver}. */
export declare interface MessageResolver {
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

/** Options for {@link createMessageResolver}. */
export declare interface MessageResolverOptions {
    /** Text by message id then locale. Include translations of the troubleshooting ids too. */
    readonly messages: MessageCatalog;
    /** Used when none of the requested languages has text. Required, so a fallback always exists. */
    readonly defaultLocale: string;
    /**
     * Explicit locale fallback chains, passed to {@link matchLocale}.
     * @defaultValue undefined, so only truncation applies.
     */
    readonly fallbacks?: MatchOptions["fallbacks"];
    /**
     * Definitions whose English text is the last resort for their ids.
     * @defaultValue undefined, so an id missing from `messages` has no text.
     */
    readonly definitions?: readonly ErrorDefinition[];
    /**
     * Replaces the built-in `{name}` and `{$name}` interpolation, for example with your MessageFormat 2 formatter. A throw falls back to the built-in.
     * @defaultValue undefined, so the built-in interpolation runs.
     */
    readonly format?: (text: string, values: Readonly<Record<string, string | number | boolean>>, locale: string) => string;
}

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
 * Normalizes any thrown value in one call. Never throws for any input; throws `TypeError` only for invalid options.
 * Prefer `createNormalizer` when you normalize more than once, so options are checked once.
 * @param input - The value to normalize.
 * @param options - Normalizer options.
 * @returns The frozen normalized error.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError } from "@maverickcer/error-cap"
 *
 * const error = normalizeError(new Error("boom"))
 * error.public.message // "An unexpected error occurred."
 * ```
 */
export declare function normalizeError(input: unknown, options?: NormalizeOptions): NormalizedError;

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

/** Observation callbacks for a normalizer. Each is optional, and a throw inside one is ignored. */
export declare interface NormalizeHooks {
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
export declare interface NormalizeOptions {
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
export declare interface Normalizer {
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

/**
 * Reads an Accept-Language header into tags, best first (by `q`, then header order). Reads at most 1000 characters and
 * `maxRanges` ranges, ignores `*`, anything that is not a tag and `q=0`. Never throws.
 * @param header - The raw header value. Anything that is not a string gives an empty list.
 * @param maxRanges - The most ranges to read from the header.
 * @defaultValue 20
 * @returns Lower-case tags, best first. Use them as the `requested` list of {@link matchLocale}.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * parseAcceptLanguage("fr-CA, fr;q=0.8, en;q=0.5") // ["fr-ca", "fr", "en"]
 * ```
 */
export declare function parseAcceptLanguage(header: unknown, maxRanges?: number): string[];

/**
 * Finds the first stack frame outside `node_modules` and the runtime, so you know which of your files threw.
 * Reads V8, Firefox and Safari stack formats. Pure string work; reads no files.
 *
 * @param stack - The stack text, such as `error.stack`. Only the first 200 lines are read, each cut at 2000 characters.
 * @param policy - Redaction applied to the file and function names. The file is cut at 500 characters, the function at 200.
 * @returns The frozen origin with `file`, `line`, `column` and, when named, `function`. Undefined when no frame is usable.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { parseOrigin } from "@maverickcer/error-cap"
 *
 * const origin = parseOrigin(new Error("boom").stack ?? "")
 * console.log(origin?.file, origin?.line)
 * ```
 * @defaultValue policy The baseline policy, with no custom rules.
 */
export declare function parseOrigin(stack: string, policy?: RedactionPolicy): ErrorOrigin | undefined;

/**
 * What a parser may use to read an unknown value safely.
 * Every reader skips getters and shares one property budget with the rest of the pass.
 */
export declare interface ParserContext {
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
export declare class ParserRegistry {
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
export declare interface ParserResult {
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

/**
 * Plans every generated document of a package's errors, as data: an index, one page per code, the report as JSON and the problem schema.
 * It is pure and writes nothing, so a build step or `error-cap report` decides where the files go. The same input
 * gives the same bytes.
 *
 * @param input - The package name, version, definition sources and an optional base address.
 * @returns The files, sorted by path.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws when two sources declare the same code and version.
 * @example
 * ```ts
 * import { planErrorReport } from "@maverickcer/error-cap"
 *
 * const { files } = planErrorReport({ package: "orders", sources: [] })
 * files.map((f) => f.path)
 * ```
 */
export declare function planErrorReport(input: ErrorReportPlanInput): {
    /** The files to write, sorted by path. */
    readonly files: readonly PlannedFile[];
};

/** One generated document: a path relative to the output folder and its text. */
export declare interface PlannedFile {
    /** The path, with `/` as the separator. */
    readonly path: string;
    /** The file text, ending in a newline. */
    readonly text: string;
}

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

/** Schema versions this build can read. */
export declare const READABLE_SCHEMA_VERSIONS: readonly number[];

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
 * Renders a report as one Markdown table, one row per error, for a docs folder. Pipes and newlines in cells are
 * escaped so the table stays valid.
 *
 * @param report - The report to render.
 * @returns The Markdown text, ending in a newline.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { createErrorReport, renderErrorReportMarkdown } from "@maverickcer/error-cap"
 *
 * const report = createErrorReport({ package: "orders", sources: [] })
 * const markdown = renderErrorReportMarkdown(report)
 * ```
 */
export declare function renderErrorReportMarkdown(report: ErrorReport): string;

/**
 * Joins a snippet into one string for a log line, with the triggering character between `⟦` and `⟧`.
 *
 * @param snippet - A snippet from `extractSnippet` or `diagnostics.snippet`.
 * @returns `before`, then the marked `at`, then `after`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { renderSnippet } from "@maverickcer/error-cap"
 *
 * renderSnippet({ before: "throw new ", at: "E", after: "rror(x)" })
 * // "throw new ⟦E⟧rror(x)"
 * ```
 */
export declare function renderSnippet(snippet: SourceSnippet): string;

/**
 * Lists the differences between a committed report and a freshly generated one. An empty list means they match. Fail
 * CI when it is not empty so the committed report never goes stale.
 *
 * @param committed - The report checked into the repository.
 * @param generated - The report made from the current definitions.
 * @returns Sorted lines such as `added ORDERS.NOT_FOUND@1`, `changed ...` or `removed ...`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { createErrorReport, reportDrift } from "@maverickcer/error-cap"
 *
 * const committed = createErrorReport({ package: "orders", sources: [] })
 * const generated = createErrorReport({ package: "orders", sources: [] })
 * const drift = reportDrift(committed, generated)
 * ```
 */
export declare function reportDrift(committed: ErrorReport, generated: ErrorReport): readonly string[];

/** The result of {@link MessageResolver.resolve}: the reader's message, its locale, and optional help and field messages. */
export declare interface ResolvedMessage {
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

/** What one reader asks for: their languages and any extra interpolation values. */
export declare interface ResolveRequest {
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

/** The schema version written to every normalized error as `schemaVersion`. It is `1`. */
export declare const SCHEMA_VERSION = 1;

/** The plain-JSON form of a normalized error. It has no prototypes and survives any JSON transport. */
export declare type SerializedError = NormalizedError;

/**
 * Produces the plain JSON form of an error, ready to send between processes. The error is rebuilt field by field,
 * so nothing outside the contract is serialized. Diagnostics and context pass redaction again. A public block this
 * library did not make is rebuilt from `definitions`.
 *
 * @param error - The normalized error.
 * @param options - Whether to include diagnostics, the limits and the redaction policy.
 * @returns A plain object with no prototypes. It has the public block, and diagnostics only with `diagnostics: true`.
 * @throws TypeError when `error` is not a valid normalized error.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError, serializeError } from "@maverickcer/error-cap"
 *
 * const plain = serializeError(normalizeError(new Error("boom")))
 * ```
 * @defaultValue options `{}`, so diagnostics are left out.
 */
export declare function serializeError(error: NormalizedError, options?: SerializeOptions): SerializedError;

/** Options for `serializeError`, `stringifyError` and `deserializeError`. */
export declare interface SerializeOptions {
    /**
     * Include the diagnostics block. Diagnostics are still redacted.
     * @defaultValue false
     */
    readonly diagnostics?: boolean;
    /**
     * Overrides for the work bounds. `maxSerializedBytes` caps the output size.
     * @defaultValue The default limits, where `maxSerializedBytes` is 65536.
     */
    readonly limits?: Partial<ResourceLimits>;
    /**
     * The definitions that say what the public data of a payload may hold. A public block this library did not make is
     * rebuilt from the definition that matches its code and version; with no match it is `CORE.UNKNOWN`'s public text.
     * The core definitions are always known.
     * @defaultValue Only the core definitions.
     */
    readonly definitions?: readonly DefinitionSource[];
    /**
     * The policy applied while rebuilding the error.
     * @defaultValue The baseline policy, with no custom rules.
     */
    readonly redaction?: RedactionPolicy;
}

/** The characters kept on each side of the triggering character. */
export declare const SNIPPET_RADIUS = 100;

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

/** One row of the store: the latest error for a fingerprint plus how often it happened. */
export declare interface StoredError {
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

/**
 * Serializes an error to a JSON string. It is `serializeError` followed by `JSON.stringify`.
 *
 * @param error - The normalized error.
 * @param options - Whether to include diagnostics, the limits and the redaction policy.
 * @returns The JSON text.
 * @throws TypeError when `error` is not a valid normalized error.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError, stringifyError } from "@maverickcer/error-cap"
 *
 * const text = stringifyError(normalizeError(new Error("boom")))
 * ```
 * @defaultValue options `{}`, so diagnostics are left out.
 */
export declare function stringifyError(error: NormalizedError, options?: SerializeOptions): string;

/**
 * The one public shape for a client. Real messages and stacks stay on the server in `diagnostics`.
 * @param given - An error this library built, from {@link tryCatch}, {@link fail} or {@link createNormalizer}. Anything
 *   else, such as an error read back from JSON, is published as `CORE.UNKNOWN`. Rebuild it first with
 *   `normalizer.normalize(value)`.
 * @param options - A resolver and the reader's locales or Accept-Language header. Omit it to send the default text.
 * @returns A frozen {@link ClientError}. It never throws.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { toClientError } from "@maverickcer/error-cap"
 *
 * const body = toClientError(error, { resolver, acceptLanguage: request.headers.get("accept-language") ?? "" })
 * ```
 */
export declare function toClientError(given: NormalizedError, options?: ClientErrorOptions): ClientError;

/**
 * Plain, flat properties describing an error for a structured logger such as LogTape. error-cap itself never logs.
 * Diagnostics such as the stack are included, so send the result only to your own log sink, never to a client.
 * @param given - A normalized error. One this library did not build is redacted and bounded again first.
 * @param options - `redaction` is the policy for that second pass.
 * @returns A frozen object of JSON values: code, level, fingerprint, retry flag, the diagnostics, the `metadata`, and
 *   `causes` and `problems` (the aggregate) as lists of `{ code, message, path?, thrownType?, originalCode? }`, at
 *   most 50 each. `causeCount` and `aggregateCount` count what the error holds, not what was cut at a size limit:
 *   `truncated` names each kind of cut, and `error.truncated` gives the number left out where it was counted.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * logger.error("Request failed", { ...toLogProperties(error) })
 * ```
 */
export declare function toLogProperties(given: NormalizedError, options?: {
    readonly redaction?: RedactionPolicy;
}): Readonly<Record<string, JsonValue>>;

/**
 * The OpenTelemetry attributes of an error: `error.type` is the code. With `exception`, also `exception.type`,
 * `exception.message` and `exception.stacktrace`, each only when the error holds it. error-cap sends nothing itself:
 * pass the result to your own span or log record. A value that is not a built error gives `CORE.UNKNOWN`.
 *
 * @param error - A built error.
 * @param options - `exception: true` adds the `exception.*` attributes.
 * @returns A frozen record of strings.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError, toOtelAttributes } from "@maverickcer/error-cap"
 *
 * toOtelAttributes(normalizeError(new Error("x"))) // { "error.type": "CORE.UNKNOWN" }
 * ```
 */
export declare function toOtelAttributes(error: NormalizedError, options?: {
    readonly exception?: boolean;
}): Readonly<Record<string, string>>;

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
 * Runs `work` and returns `[data, error]`, catching every failure and returning a normalized, redacted, identified
 * error instead of an unknown one. Never throws and the promise never rejects.
 *
 * A promise or thenable, or a function returning one, gives a promise. A synchronous function gives the result itself,
 * unless `signal` or `timeoutMs` is set. A function receives `{ signal }`, which fires on the caller's abort or the
 * timeout. A thrown value goes through {@link createNormalizer} with your `definitions` and `parsers`, so the error
 * has a code, a message id and troubleshooting. error-cap does not log; pass the error to your logger.
 *
 * Limit: work a function starts and does not await cannot be caught.
 *
 * This overload takes a promise or thenable.
 * @param work - The promise or thenable to wait for.
 * @param options - Definitions, parsers, redaction, `signal`, `timeoutMs` and `serialize`.
 * @returns A promise of `[data, undefined]` or `[undefined, error]`. It never rejects.
 * @remarks Runtimes: any runtime with ES2022; `timeoutMs` needs `setTimeout`, and without it the result is a
 * `CORE.UNSUPPORTED_RUNTIME` error.
 * @example
 * ```ts
 * import { tryCatch } from "@maverickcer/error-cap"
 *
 * const ordersUrl = "/api/orders/7"
 * const [data, error] = await tryCatch(fetch(ordersUrl).then((r) => r.json()))
 * if (error) console.log(error.identity.code)
 * ```
 */
export declare function tryCatch<T, const O extends TryCatchOptions = Record<never, never>>(work: PromiseLike<T>, options?: O): Promise<Result<T, TypedError<O>>>;

/**
 * Runs a synchronous function and returns the result itself, not a promise. `signal` and `timeoutMs` are not accepted
 * here, because a synchronous call cannot be interrupted.
 * @param work - The function to run. It receives `{ signal }`.
 * @param options - Definitions, parsers, redaction and `serialize`.
 * @returns `[data, undefined]` or `[undefined, error]`. It never throws.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * const [config, error] = tryCatch(() => JSON.parse(text) as { port: number })
 * if (!error) console.log(config.port)
 * ```
 */
export declare function tryCatch<T, const O extends Omit<TryCatchOptions, "signal" | "timeoutMs"> = Record<never, never>>(work: (context: TryCatchContext) => T extends PromiseLike<unknown> ? never : T, options?: O & {
    readonly signal?: never;
    readonly timeoutMs?: never;
}): Result<T, TypedError<O>>;

/**
 * Runs a function that returns a promise and waits for it. The function receives `{ signal }`, which fires on the
 * caller's abort or the timeout.
 * @param work - The function to run. Pass `signal` on to the work that can stop.
 * @param options - Definitions, parsers, redaction, `signal`, `timeoutMs` and `serialize`.
 * @returns A promise of `[data, undefined]` or `[undefined, error]`. It never rejects.
 * @remarks Runtimes: any runtime with ES2022; `timeoutMs` needs `setTimeout`, and without it the result is a
 * `CORE.UNSUPPORTED_RUNTIME` error.
 * @example
 * ```ts
 * const [order, error] = await tryCatch(() => loadOrder(id), { timeoutMs: 5_000 })
 * if (error) console.log(error.identity.code)
 * ```
 */
export declare function tryCatch<T, const O extends TryCatchOptions = Record<never, never>>(work: (context: TryCatchContext) => PromiseLike<T>, options?: O): Promise<Result<T, TypedError<O>>>;

/**
 * Runs a function whose result type is not known to be a promise, when `signal` or `timeoutMs` is set. The result is
 * always a promise, because the wait may end early.
 * @param work - The function to run. It receives `{ signal }`.
 * @param options - Options that include `signal` or `timeoutMs`, plus definitions, parsers, redaction and `serialize`.
 * @returns A promise of `[data, undefined]` or `[undefined, error]`. It never rejects.
 * @remarks Runtimes: any runtime with ES2022; `timeoutMs` needs `setTimeout`, and without it the result is a
 * `CORE.UNSUPPORTED_RUNTIME` error.
 * @example
 * ```ts
 * const [value, error] = await tryCatch(() => readCache(key), { timeoutMs: 200 })
 * if (error) console.log(error.identity.code)
 * ```
 */
export declare function tryCatch<T, const O extends TryCatchOptions>(work: (context: TryCatchContext) => T, options: O & ({
    readonly signal: AbortSignalLike;
} | {
    readonly timeoutMs: number;
})): Promise<Result<Awaited<T>, TypedError<O>>>;

/**
 * Runs a synchronous function with options that may or may not hold a `signal` or `timeoutMs`, so the result may
 * or may not be a promise. Await it.
 */
export declare function tryCatch<T, const O extends TryCatchOptions>(work: (context: TryCatchContext) => T, options: O): Result<Awaited<T>, TypedError<O>> | Promise<Result<Awaited<T>, TypedError<O>>>;

/** What `work` receives when it is a function. */
export declare interface TryCatchContext {
    /** Fires on the caller's abort or the timeout, so the work can stop too. */
    readonly signal: AbortSignalLike;
}

/** Options for {@link tryCatch}. The normalization fields come from {@link NormalizeOptions}. */
export declare interface TryCatchOptions extends NormalizeOptions {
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
     * Return the public serialized form of the error instead of the in-process one. Diagnostics follow `serialize.diagnostics`.
     * @defaultValue undefined, so the in-process error is returned.
     */
    readonly serialize?: SerializeOptions;
}

/** The error type `tryCatch` returns for options `O`: a {@link NormalizedError} whose code is {@link ErrorCodesOf}. */
export declare type TypedError<O> = NormalizedError<ErrorCodesOf<O>>;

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

/**
 * Checks that every error a package declares can be shown in every supported language: text exists for each message
 * id and troubleshooting id, placeholders are declared parameters, and ids are not shared by two errors. Returns the
 * problems; an empty list means complete. Run it in the package's tests.
 *
 * @param options - The definitions, the messages to check, the default locale and the extra locales to require.
 * @returns `ok` is true when `problems` is empty.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Throws a TypeError when `defaultLocale` is not a language tag.
 * @example
 * ```ts
 * import { defineError, verifyCatalog } from "@maverickcer/error-cap"
 *
 * const orderMissing = defineError({
 namespace: "ORDERS",
 code: "NOT_FOUND",
 category: "not-found",
 publicMessage: "We could not find that order.",
 })
 * const { ok, problems } = verifyCatalog({
 *   definitions: [orderMissing],
 *   messages: { "orders.not_found": { en: "We could not find that order." } },
 *   defaultLocale: "en",
 * })
 * ```
 */
export declare function verifyCatalog(options: VerifyCatalogOptions): {
    /** True when no problem was found. */
    readonly ok: boolean;
    /** Every problem found; empty when `ok` is true. */
    readonly problems: readonly CatalogProblem[];
};

/** Input for `verifyCatalog`. */
export declare interface VerifyCatalogOptions {
    /** The definitions or catalogs whose ids the messages must cover. */
    readonly definitions: readonly DefinitionSource[];
    /** The translated texts to check, by id and language tag. */
    readonly messages: MessageCatalog;
    /** The language every id must have text in. Throws when it is not a language tag. */
    readonly defaultLocale: string;
    /**
     * Every locale that must have text for every id, besides the default locale.
     * @defaultValue undefined, so only the default locale is required.
     */
    readonly locales?: readonly string[];
    /**
     * Also require `developerFix` on every definition whose troubleshooting action is not `fix-input`.
     * @defaultValue false
     */
    readonly requireDeveloperFix?: boolean;
}

/**
 * Adds the source snippet for the error's origin. Read the file yourself and pass its text; this function reads no files.
 *
 * @param error - The normalized error. It needs `diagnostics.origin`.
 * @param source - The text of `origin.file`.
 * @param policy - Redaction applied to the snippet text.
 * @returns A frozen copy with `diagnostics.snippet` set. The same `error` when it has no origin or the origin lies outside `source`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError, withSnippet } from "@maverickcer/error-cap"
 *
 * const error = normalizeError(new Error("boom"))
 * const withSource = withSnippet(error, "throw new Error('boom')")
 * console.log(withSource.diagnostics?.snippet)
 * ```
 * @defaultValue policy The baseline policy, with no custom rules.
 */
export declare function withSnippet(error: NormalizedError, source: string, policy?: RedactionPolicy): NormalizedError;

/** Schema version this build writes. */
export declare const WRITTEN_SCHEMA_VERSION = 1;

export { }
