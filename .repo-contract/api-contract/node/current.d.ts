/**
 * Adds the 100 characters before and after the exact character that triggered the error, taken from the file named in
 * the error's origin. The text comes from your `read` function, so this entry opens no file itself. A forged stack can name
 * any path, so your `read` decides which paths it serves. Never throws; a `read` that fails or finds nothing returns the error unchanged. Meant for
 * development and the dev panel: in production the file is usually a bundle.
 *
 * @param error - The normalized error whose origin names the file.
 * @param options - Your `read` function and a redaction policy.
 * @returns The error with a snippet in its origin, or the same error when there is no origin or no text.
 * @remarks Runtimes: Node.js only.
 * @example
 * ```ts
 * import { normalizeError } from "@maverickcer/error-cap"
 * import { attachSourceSnippet } from "@maverickcer/error-cap/node"
 *
 * const read = async (file: string) => (file.endsWith(".ts") ? readFile(file, "utf8") : undefined)
 * const error = await attachSourceSnippet(normalizeError(new Error("boom")), { read })
 * console.log(error.diagnostics?.origin?.file)
 * ```
 */
export declare function attachSourceSnippet(error: NormalizedError, options: SourceSnippetOptions): Promise<NormalizedError>;

/** A namespaced extension category, written `owner:name`, for example `acme:billing`. */
declare type CustomCategory = `${string}:${string}`;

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

/** The stable identity of an error: who owns it, its full code and the version of its meaning. */
declare interface ErrorIdentity<C extends string = string> {
    /** Upper-case owner segment, for example `PAYMENT`. */
    readonly namespace: string;
    /** Full stable code, `NAMESPACE.CODE`, for example `PAYMENT.INSUFFICIENT_FUNDS`. */
    readonly code: C;
    /** Increase when the meaning of the code changes. Starts at 1. */
    readonly version: number;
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

/** A published parameter value. */
declare type ParameterValue = boolean | number | string;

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

/** Options for {@link attachSourceSnippet}. */
export declare interface SourceSnippetOptions {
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
