/** Options for {@link toClientError}. The locale and value fields come from {@link ResolveRequest}. */
declare interface ClientErrorOptions extends ResolveRequest {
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

/** One failing field: where it is, what is wrong and its message id. */
declare interface FieldProblem extends PublicFieldProblem {
    /** `validation.<code>`, the key translators use for this problem. */
    readonly messageId: string;
    /** The interpolated text. Set only by {@link MessageResolver.resolve}, and only when text for `messageId` exists. */
    readonly message?: string;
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

/** A framework-neutral HTTP response: a status, headers and a public-only body. Pass the parts to your framework's response. */
export declare interface HttpResponseDescriptor {
    /** The HTTP status code, an integer from 100 to 599. */
    readonly status: number;
    /** Header names in lower case. Always holds `content-type`, `x-content-type-options: nosniff` and a sandboxing `content-security-policy`; may hold the correlation id and `retry-after`. */
    readonly headers: Readonly<Record<string, string>>;
    /** The public block, the retry advice and the correlation id. Send it as JSON. */
    readonly body: SerializedError;
}

/** Options for {@link toHttpResponse}. The `limits` and `redaction` options are the serializer's. */
export declare interface HttpResponseOptions extends Pick<SerializeOptions, "limits" | "redaction"> {
    /**
     * The application's own policy: a number or a function of the error. A status that carries no body (1xx, 204, 205,
     * 304) or is outside 100 to 599 throws `RangeError`.
     * @defaultValue undefined, so the status is the `httpStatus` of the error's definition, or 500.
     */
    readonly status?: number | ((error: NormalizedError) => number);
    /**
     * The definitions whose `httpStatus` gives the status when `status` is left out. The core definitions are always known.
     * @defaultValue undefined, so only the core definitions are known.
     */
    readonly definitions?: readonly DefinitionSource[];
    /**
     * The `cache-control` header. A string replaces the default and `false` leaves the header out.
     * @defaultValue "no-store"
     */
    readonly cacheControl?: string | false;
    /**
     * The `strict-transport-security` header, for an app that sets it on every response.
     * @defaultValue undefined, so the header is left to the server or edge.
     */
    readonly strictTransportSecurity?: string;
    /**
     * Header that carries the correlation id when the error has one. The name is lower-cased.
     * @defaultValue undefined, so no correlation header is sent.
     */
    readonly correlationHeader?: string;
    /**
     * Send `Retry-After` (whole seconds, rounded up) when the error carries `retryAfterMs`.
     * @defaultValue true
     */
    readonly retryAfter?: boolean;
}

/**
 * The status function for `toHttpResponse` and `toProblemDetails`: each definition's `httpStatus`, with error-cap's own
 * definitions always included. A code with no status, and a value that is not a built error, gives `fallback`.
 *
 * @param sources - Definitions or catalogs that carry `httpStatus`.
 * @param fallback - The status for any other code, an integer from 100 to 599.
 * @returns A function from an error to a status.
 * @throws RangeError when `fallback` is not an integer from 100 to 599.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { httpStatusFrom } from "@maverickcer/error-cap/http"
 *
 * const status = httpStatusFrom([], 500)
 * ```
 */
export declare function httpStatusFrom(sources: readonly DefinitionSource[], fallback: number): (error: NormalizedError) => number;

/**
 * Tells whether a value, such as a parsed response body, has the shape `toProblemDetails` builds.
 *
 * @param value - Anything.
 * @returns True when the required members are present with the right types. Extra members are allowed.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. It never throws.
 * @example
 * ```ts
 * import { isProblemDetails } from "@maverickcer/error-cap/http"
 *
 * isProblemDetails({ status: 404 }) // false
 * ```
 */
export declare function isProblemDetails(value: unknown): value is ProblemDetails;

/** A JSON-safe value. */
declare type JsonValue = null | boolean | number | string | readonly JsonValue[] | {
    readonly [key: string]: JsonValue;
};

/**
 * How a locale was chosen. `exact` is the requested tag, `fallback` an explicit fallback, `language` a truncated tag
 * and `default` the default locale.
 */
declare type LocaleMatch = "exact" | "fallback" | "language" | "default";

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

/** The problem codes a field may carry. Each has the message id `validation.<code>`. */
declare const PROBLEM_CODES: readonly ["invalid", "required", "taken", "mismatch", "string", "number", "integer", "boolean", "date", "array", "object", "literal", "picklist", "email", "url", "uuid", "non_empty", "min_length", "max_length", "length", "min_value", "max_value", "gt_value", "lt_value", "value", "regex", "starts_with", "ends_with", "includes", "check"];

/** One of {@link PROBLEM_CODES}. */
declare type ProblemCode = (typeof PROBLEM_CODES)[number];

/** An RFC 9457 problem details object (`application/problem+json`). Built from the client shape, so it never holds diagnostics. */
export declare interface ProblemDetails {
    /** The problem type URI: the `typeBase` followed by the error code, or "about:blank" without a base. */
    readonly type: string;
    /**
     * Always present. With "about:blank", the HTTP status phrase (RFC 9457 4.2.1). With a `typeBase`, the definition's
     * `title` when `definitions` holds one, else the status phrase (RFC 9457 3.1.3: stable per type).
     */
    readonly title: string;
    /** The HTTP status code. */
    readonly status: number;
    /** The public message, localized when the options carry a resolver. */
    readonly detail: string;
    /** The URI of this occurrence. Absent unless the options set `instance`. */
    readonly instance?: string;
    /** The stable error code, for example "STRIPE.RATE_LIMITED". */
    readonly code: string;
    /** The error category, for example "validation". */
    readonly category: string;
    /** The message id for the client to translate. Absent when the server localized the text. */
    readonly messageId?: string;
    /** The next step for the reader. Absent when the error has none. */
    readonly nextStep?: {
        /** What the reader can do. */
        readonly action: TroubleshootingAction;
        /** The help text, when the error has one. */
        readonly text?: string;
    };
    /** The declared parameters. Absent when the error has none. */
    readonly parameters?: Readonly<Record<string, ParameterValue>>;
    /** Per-field problems, such as validation issues. Absent when the error has none. */
    readonly errors?: readonly {
        /** Where the problem is: identifiers and array indexes, outermost first; any other segment is `"?"`. */
        readonly path: readonly (string | number)[];
        /** What is wrong, one of `PROBLEM_CODES`. */
        readonly code: ProblemCode;
        /** The message id of the problem. */
        readonly messageId?: string;
        /** The readable message of the problem. */
        readonly message?: string;
    }[];
    /** Seconds to wait before trying again. Absent when the error gives no delay. */
    readonly retryAfterSeconds?: number;
    /** Whether trying again can help: true, false or "unknown". */
    readonly retryable: RetryMetadata["retryable"];
    /** Members the options added. */
    readonly [extension: string]: unknown;
}

/** Options for {@link toProblemDetails}. The inherited options control message localization. */
export declare interface ProblemDetailsOptions extends ClientErrorOptions {
    /**
     * The application's own policy: a number or a function of the error. A status that carries no body (1xx, 204, 205,
     * 304) or is outside 100 to 599 throws `RangeError`.
     * @defaultValue undefined, so the status is the `httpStatus` of the error's definition (from `definitions`), or 500.
     */
    readonly status?: number | ((error: NormalizedError) => number);
    /**
     * Prefix for the `type` URI, such as your errors page address ending in a slash. The error code is appended. Without it `type` is `about:blank`.
     * @defaultValue undefined, so `type` is "about:blank".
     */
    readonly typeBase?: string;
    /**
     * The `instance` URI of this occurrence, such as a request path or id. Control characters and line breaks are
     * removed and the text is cut at 2048 characters; an empty result leaves `instance` out.
     * @defaultValue undefined, so `instance` is left out.
     */
    readonly instance?: string;
    /**
     * Extra members of the problem body. A name the body already declares, or one that is unsafe (`__proto__`,
     * `constructor`, `prototype`), throws `TypeError`.
     * @defaultValue No extensions.
     */
    readonly extensions?: Readonly<Record<string, JsonValue>>;
    /**
     * Replaces the `title`. Return undefined to keep the default.
     * @defaultValue undefined, so the default title applies.
     */
    readonly titles?: (status: number, error: NormalizedError) => string | undefined;
    /**
     * The definitions that hold per-type titles (used only with a `typeBase`, so the title is stable for a type) and the
     * `httpStatus` that gives the status when `status` is left out.
     * @defaultValue undefined, so the title is the status phrase and only the core definitions give a status.
     */
    readonly definitions?: readonly DefinitionSource[];
}

/** The OpenAPI 3.1 schema object of the problem body {@link toProblemDetails} builds. */
export declare const problemDetailsSchema: Readonly<Record<string, JsonValue>>;

/** An HTTP response carrying a problem, for any framework. */
export declare interface ProblemResponseDescriptor {
    /** The status of the problem. */
    readonly status: number;
    /** `content-type`, and `content-language` and `retry-after` when known. */
    readonly headers: Readonly<Record<string, string>>;
    /** The problem itself. Send it as JSON. */
    readonly body: ProblemDetails;
}

/** Options for {@link toProblemResponse}. */
export declare interface ProblemResponseOptions {
    /**
     * The language of the text, sent as `content-language`.
     * @defaultValue undefined, so there is no `content-language` header.
     */
    readonly locale?: string;
    /**
     * The `cache-control` header. A string replaces the default and `false` leaves the header out.
     * @defaultValue "no-store"
     */
    readonly cacheControl?: string | false;
    /**
     * The `strict-transport-security` header, for an app that sets it on every response.
     * @defaultValue undefined, so the header is left to the server or edge.
     */
    readonly strictTransportSecurity?: string;
}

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

/** The plain-JSON form of a normalized error. It has no prototypes and survives any JSON transport. */
declare type SerializedError = NormalizedError;

/** Options for `serializeError`, `stringifyError` and `deserializeError`. */
declare interface SerializeOptions {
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

/**
 * Builds a framework-neutral response description. The body holds only `schemaVersion`, `identity`, `category`,
 * `level`, `public`, `retry` and `context.correlationId`, with `groups` and `causes` empty: no other context member,
 * group, cause, aggregate child, truncation record or diagnostic. A value that is not a built error is sent as
 * `CORE.UNKNOWN`.
 *
 * @param given - The built error to send.
 * @param settings - The status policy, an optional correlation header and the serializer's limits and redaction.
 * @returns A frozen descriptor with `status`, `headers` and `body`.
 * @throws RangeError when a given status is not an integer from 100 to 599 or carries no body (1xx, 204, 205, 304).
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError } from "@maverickcer/error-cap"
 * import { toHttpResponse } from "@maverickcer/error-cap/http"
 *
 * const error = normalizeError(new Error("boom"))
 * const response = toHttpResponse(error)
 * console.log(response.status, response.headers["content-type"])
 * ```
 */
export declare function toHttpResponse(given: NormalizedError, settings?: HttpResponseOptions): HttpResponseDescriptor;

/**
 * Builds RFC 9457 problem details for any HTTP framework. `title` is a stable phrase, `detail` is the public message
 * (localized when the options carry a resolver) and `nextStep` is what the reader can do. The object is built from the
 * client shape, so it never holds diagnostics. A value that is not a built error is published as `CORE.UNKNOWN`.
 *
 * @param error - The built error to describe.
 * @param settings - The status policy, the `typeBase` and `instance` URIs, extensions, titles and the message localization options.
 * @returns A frozen problem details object. Send it with the content type `application/problem+json`.
 * @throws RangeError when a given status is not an integer from 100 to 599 or carries no body (1xx, 204, 205, 304). TypeError for a reserved extension name.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError } from "@maverickcer/error-cap"
 * import { toProblemDetails } from "@maverickcer/error-cap/http"
 *
 * const error = normalizeError(new Error("boom"))
 * const problem = toProblemDetails(error, { instance: "/orders/42" })
 * console.log(problem.type, problem.status) // "about:blank" 500
 * ```
 */
export declare function toProblemDetails(error: NormalizedError, settings?: ProblemDetailsOptions): ProblemDetails;

/**
 * Describes the HTTP response of a problem, with the content type `application/problem+json`.
 *
 * @param problem - A problem from `toProblemDetails`.
 * @param settings - `locale` is the language of the text, sent as `content-language`; `cacheControl` replaces `no-store`.
 * @returns A frozen status, headers and body.
 * @throws TypeError when `problem` is not a problem details object. RangeError when its status carries no body.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { normalizeError } from "@maverickcer/error-cap"
 * import { toProblemDetails, toProblemResponse } from "@maverickcer/error-cap/http"
 *
 * const problem = toProblemDetails(normalizeError(new Error("boom")))
 * const { status, headers, body } = toProblemResponse(problem)
 * const response = new Response(JSON.stringify(body), { status, headers })
 * ```
 * @defaultValue options `{}`, so there is no `content-language` header.
 */
export declare function toProblemResponse(problem: ProblemDetails, settings?: ProblemResponseOptions): ProblemResponseDescriptor;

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
