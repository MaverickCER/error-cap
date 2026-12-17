/** A JSON-safe value. */
export type JsonValue =
  null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue }

/** The built-in category vocabulary (taxonomy version 1). */
export type ErrorCategory =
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
  | "unknown"

/** A namespaced extension category, written `owner:name`, for example `acme:billing`. */
export type CustomCategory = `${string}:${string}`

/** The stable identity of an error: who owns it, its full code and the version of its meaning. */
export interface ErrorIdentity<C extends string = string> {
  /** Upper-case owner segment, for example `PAYMENT`. */
  readonly namespace: string
  /** Full stable code, `NAMESPACE.CODE`, for example `PAYMENT.INSUFFICIENT_FUNDS`. */
  readonly code: C
  /** Increase when the meaning of the code changes. Starts at 1. */
  readonly version: number
}

/** Whether trying the same call again can succeed. `"unknown"` means the source did not say. */
export type Retryability = true | false | "unknown"

/** Advice about retrying, from the error source. */
export interface RetryMetadata {
  /** Whether a retry can succeed. */
  readonly retryable: Retryability
  /** Milliseconds to wait before retrying, when the source gave a delay. */
  readonly retryAfterMs?: number
  /** Why the error is or is not retryable, in plain words. */
  readonly reason?: string
}

/** What the reader can do about an error. */
export type TroubleshootingAction =
  | "retry"
  | "retry-later"
  | "wait"
  | "fix-input"
  | "check-connection"
  | "sign-in"
  | "use-another-method"
  | "contact-support"

/** Every troubleshooting action, for validation and for building menus. */
export const TROUBLESHOOTING_ACTIONS: readonly TroubleshootingAction[] = Object.freeze([
  "retry",
  "retry-later",
  "wait",
  "fix-input",
  "check-connection",
  "sign-in",
  "use-another-method",
  "contact-support",
])

/** Plain-language help for the reader: an id for translation and the kind of action it asks for. */
export interface TroubleshootingData {
  /** The message id of the help text, so it can be translated like any other message. */
  readonly id: string
  /** The kind of step the reader should take. */
  readonly action: TroubleshootingAction
}

/**
 * What a definition declares for one public parameter. A value that does not fit is left out of the public data; it is
 * never published as another type.
 */
export type ParameterSpec =
  | {
      /** `true` or `false`. */
      readonly type: "boolean"
    }
  | {
      /** A whole number (`integer`) or a finite number (`number`). */
      readonly type: "integer" | "number"
      /**
       * The smallest value published.
       * @defaultValue Above -1e12.
       */
      readonly min?: number
      /**
       * The largest value published.
       * @defaultValue Below 1e12.
       */
      readonly max?: number
    }
  | {
      /** An ISO 8601 date, or a date and time with `Z` or an offset. */
      readonly type: "date"
    }
  | {
      /** One of the listed texts. */
      readonly type: "enum"
      /** The texts that may be published. */
      readonly values: readonly string[]
    }
  | {
      /** Free text, published as given with control characters removed. */
      readonly type: "text"
      /** Why this text may reach a client. */
      readonly reason: string
      /**
       * The most characters published, 1 to 2000. Longer text is cut.
       * @defaultValue 200
       */
      readonly maxLength?: number
    }

/** A published parameter value. */
export type ParameterValue = boolean | number | string

/** The problem codes a field may carry. Each has the message id `validation.<code>`. */
export const PROBLEM_CODES = Object.freeze([
  "invalid",
  "required",
  "taken",
  "mismatch",
  "string",
  "number",
  "integer",
  "boolean",
  "date",
  "array",
  "object",
  "literal",
  "picklist",
  "email",
  "url",
  "uuid",
  "non_empty",
  "min_length",
  "max_length",
  "length",
  "min_value",
  "max_value",
  "gt_value",
  "lt_value",
  "value",
  "regex",
  "starts_with",
  "ends_with",
  "includes",
  "check",
] as const)

/** One of {@link PROBLEM_CODES}. */
export type ProblemCode = (typeof PROBLEM_CODES)[number]

/** One failing field as published: where it is and what is wrong. */
export interface PublicFieldProblem {
  /** Identifier segments and array indexes, outermost first. Any other segment is `"?"`. */
  readonly path: readonly (string | number)[]
  /** What is wrong with the field. */
  readonly code: ProblemCode
}

/** The part of an error that is safe to send to a client. */
export interface PublicErrorData {
  /** The definition's default-language message, its placeholders filled from the declared parameters. */
  readonly message: string
  /** A stable string any i18n tool can key on. */
  readonly messageId: string
  /** What the reader can do about it; absent when there is nothing for them to do. */
  readonly troubleshooting?: TroubleshootingData
  /** The declared parameters whose values fit their declarations. */
  readonly parameters?: Readonly<Record<string, ParameterValue>>
  /** The failing fields. */
  readonly fields?: readonly PublicFieldProblem[]
}

/** Server-side detail that can hold sensitive text. It is redacted, and it never goes to a client. */
export interface DiagnosticErrorData {
  /** The real message of the thrown value, redacted. */
  readonly message?: string
  /** The stack trace, redacted. Absent when stacks are turned off. */
  readonly stack?: string
  /** The class name or `typeof` of the thrown value, such as `TypeError`. Matches `^[A-Za-z][A-Za-z0-9_.]{0,63}$`. */
  readonly thrownType?: string
  /** Which parser or adapter recognized the error. */
  readonly source?: string
  /** The provider that raised the error, such as `stripe`. */
  readonly provider?: string
  /** The code the source used, before it was mapped to this error. */
  readonly originalCode?: string
  /** What the developer should do to fix it, in plain words. Server side only. */
  readonly fix?: string
  /** A page that explains the error. Server side only. */
  readonly docs?: string
  /** Where in the code the error was raised. */
  readonly origin?: ErrorOrigin
  /** The source text around the origin. */
  readonly snippet?: SourceSnippet
  /** Extra named facts from the parser, limited in count and size. */
  readonly metadata?: Readonly<Record<string, JsonValue>>
}

/** Where and for whom an error happened. The caller supplies it; error-cap never invents ids. */
export interface ErrorContext {
  /** The product feature. */
  readonly feature?: string
  /** The package that raised the error. */
  readonly package?: string
  /** The business domain. */
  readonly domain?: string
  /** The operation being performed. */
  readonly operation?: string
  /** The external provider involved. */
  readonly provider?: string
  /** The id of the request. */
  readonly requestId?: string
  /** The id that ties related requests together. */
  readonly correlationId?: string
  /** The distributed trace id. */
  readonly traceId?: string
  /** The id of the resource the error concerns. */
  readonly resourceId?: string
  /** When it happened, in ISO 8601, from a clock the caller supplies. A time of day needs `Z` or an offset. */
  readonly timestamp?: string
}

/** Why part of an error was dropped. */
export type TruncationKind =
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
  | "output-size"

/** Records that information was dropped, so a truncated tree is never mistaken for a complete one. */
export interface TruncationRecord {
  /** The reason it was dropped. */
  readonly kind: TruncationKind
  /** The path of the dropped part. */
  readonly where?: string
  /** How many items were dropped, when counted. */
  readonly omitted?: number
}

/** Marks an error as retired, so callers can move to its replacement. */
export interface DeprecationInfo {
  /** The package version that deprecated it. */
  readonly since: string
  /** The code that replaces it. */
  readonly replacedBy?: string
  /** The code is no longer emitted. */
  readonly retired?: boolean
}

/** Severity, named exactly like LogTape's levels so `logger[error.level](...)` works and a transport can filter on it. */
export type ErrorLevel = "trace" | "debug" | "info" | "warning" | "error" | "fatal"

/** Every level from least to most severe. */
export const ERROR_LEVELS: readonly ErrorLevel[] = Object.freeze([
  "trace",
  "debug",
  "info",
  "warning",
  "error",
  "fatal",
])

/** Where in the code the error was raised, from the first stack frame outside `node_modules` and runtime internals. */
export interface ErrorOrigin {
  /** The file path or URL from the stack frame. */
  readonly file: string
  /** The line, counting from 1. */
  readonly line: number
  /** The column, counting from 1. */
  readonly column: number
  /** The function name, when the frame had one. */
  readonly function?: string
}

/** Source text around the origin: up to 100 characters on each side, and the exact character that triggered the error. */
export interface SourceSnippet {
  /** Up to 100 characters before the failing character. */
  readonly before: string
  /** The exact character at the failing line and column. */
  readonly at: string
  /** Up to 100 characters after it. */
  readonly after: string
}

/** Any thrown value in one predictable shape, with public and diagnostic data kept apart. */
export interface NormalizedError<C extends string = string> {
  /** The serialized format version. Only version 1 can be read. */
  readonly schemaVersion: number
  /** Who owns the error and its stable code. */
  readonly identity: ErrorIdentity<C>
  /** The kind of failure, from the built-in or a custom vocabulary. */
  readonly category: ErrorCategory | CustomCategory
  /** How serious the error is. Use it to filter dashboards and pick a log level. */
  readonly level: ErrorLevel
  /** Named groups, `package` or `package:feature`, from the definition and from the consumer. Free for dashboards to filter on. */
  readonly groups: readonly string[]
  /** Data safe to send to a client. */
  readonly public: PublicErrorData
  /** Server-side data. Absent when diagnostics are off or the value was deserialized without them. */
  readonly diagnostics?: DiagnosticErrorData
  /** Advice about retrying. */
  readonly retry: RetryMetadata
  /** Set when the definition is retired. */
  readonly deprecated?: DeprecationInfo
  /** Request and feature ids the caller attached. */
  readonly context?: ErrorContext
  /** Ordinary causal chain, nearest cause first. */
  readonly causes: readonly NormalizedError[]
  /** Aggregate children. These are siblings of a failed group, not causes. */
  readonly aggregate?: {
    /** The sibling errors of the failed group. */
    readonly errors: readonly NormalizedError[]
  }
  /** What was dropped to stay within the limits. */
  readonly truncated?: readonly TruncationRecord[]
}

/** Hard bounds on the work error-cap does for one error. Anything cut is recorded in `truncated`. */
export interface ResourceLimits {
  /** Most causes followed in one chain. */
  readonly maxCauseDepth: number
  /** Most children read from one aggregate. */
  readonly maxAggregateErrors: number
  /** Most errors read in one pass, causes and children included. */
  readonly maxErrorNodes: number
  /** Deepest nesting read inside a value. */
  readonly maxTraversalDepth: number
  /** Most properties read in one pass. */
  readonly maxInspectedProperties: number
  /** Longest string kept, in characters. */
  readonly maxStringLength: number
  /** Most metadata entries kept per error. */
  readonly maxMetadataEntries: number
  /** Largest serialized output, in bytes. The smallest possible error is about 400 bytes, so a lower limit is not met. */
  readonly maxSerializedBytes: number
  /** Most validation issues read from one result. */
  readonly maxValidationIssues: number
  /** Most parser runs in one pass. */
  readonly maxParserExecutions: number
}
