/**
 * The planned files that differ from what is there now.
 *
 * @param plan - The planned files.
 * @param read - Returns the current text of a planned path, or undefined when the file is not there. A throw counts as
 *   missing.
 * @returns The paths that are missing or different, in plan order. Empty means nothing drifted.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * const drifted = compareReportPlan(plan, (path) => files.get(path))
 * ```
 */
export declare function compareReportPlan(plan: {
    readonly files: readonly PlannedFile[];
}, read: (path: string) => string | undefined): readonly string[];

/** A namespaced extension category, written `owner:name`, for example `acme:billing`. */
declare type CustomCategory = `${string}:${string}`;

/** The English words, used when a message is not replaced. */
export declare const defaultToolingMessages: ToolingMessages;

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

/** A JSON-safe value. */
declare type JsonValue = null | boolean | number | string | readonly JsonValue[] | {
    readonly [key: string]: JsonValue;
};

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
 * Reads the words of `error-cap report`.
 *
 * @param args - The command line words, starting with `report`.
 * @param messages - Replacements for the words said to a person.
 * @returns The options, or `{ ok: false, message }` when a flag is missing or both `--check` and `--write` are given.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { parseReportArguments } from "@maverickcer/error-cap/tooling"
 *
 * const parsed = parseReportArguments(["report", "--definitions", "d.mjs", "--out", "pages", "--check"])
 * ```
 */
export declare function parseReportArguments(args: readonly string[], messages?: Partial<ToolingMessages>): ReportArguments;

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

/** The flags of `error-cap report`, read from a command line. */
export declare type ReportArguments = {
    /** True when the flags are usable. */
    readonly ok: true;
    /** The definitions module to import. */
    readonly definitions: string;
    /** The folder the pages are written to or checked in. */
    readonly out: string;
    /** Write the files, or only check them. */
    readonly mode: "check" | "write";
    /** The package name, `package` when not given. */
    readonly name: string;
    /** The address the pages are published to, when given. */
    readonly baseUrl?: string;
} | {
    /** False when a flag is missing or both modes are given. */
    readonly ok: false;
    /** Why the words could not be used. */
    readonly message: string;
};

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

/** The words the tooling functions say to a person. Replace any of them to translate or reword. */
export declare interface ToolingMessages {
    /**
     * Said when the report command is missing a flag or has both modes.
     * @defaultValue "error-cap report needs --definitions <module>, --out <dir> and exactly one of --check or --write."
     */
    readonly reportNeedsFlags: string;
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

/**
 * The planned paths that would leave the output folder when joined to it. Check before any write.
 *
 * @param plan - The planned files.
 * @returns Every path that is empty, absolute, drive-lettered, backslashed, NUL-bearing or has an empty, `.` or `..`
 *   segment. Empty means every path is safe.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * if (unsafeReportPaths(plan).length > 0) throw new Error("unsafe plan")
 * ```
 */
export declare function unsafeReportPaths(plan: {
    readonly files: readonly PlannedFile[];
}): readonly string[];

export { }
