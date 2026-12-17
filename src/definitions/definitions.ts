import { CREATED, ownView, define, ownRead } from "../built/index.js"
import { placeholderNames } from "../fill/index.js"
import { ERROR_LEVELS, TROUBLESHOOTING_ACTIONS } from "../types/index.js"
import type {
  CustomCategory,
  NormalizedError,
  DeprecationInfo,
  ErrorCategory,
  ErrorIdentity,
  ErrorLevel,
  ParameterSpec,
  PublicFieldProblem,
  RetryMetadata,
  TroubleshootingAction,
} from "../types/index.js"

const SEGMENT = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/
const CATEGORY =
  /^(?:validation|authentication|authorization|payment|network|database|timeout|cancellation|configuration|conflict|not-found|rate-limit|resource-exhausted|unavailable|integrity|serialization|runtime|unknown)$/
const CUSTOM_CATEGORY = /^[a-z][a-z0-9-]{0,31}:[a-z][a-z0-9-]{0,63}$/
const PARAM = /^[A-Za-z][A-Za-z0-9_]{0,63}$/
// Any printable text up to 500 characters: dotted ids, or an English sentence used as the key (gettext style).
const MESSAGE_ID =
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point of this pattern
  /^[^\u0000-\u001f\u007f\s][^\u0000-\u001f\u007f]{0,498}[^\u0000-\u001f\u007f\s]$|^[^\u0000-\u001f\u007f\s]$/
const GROUP = /^[a-z][a-z0-9-]{0,31}(?::[a-z][a-z0-9-]{0,31}){0,3}$/
export const MAX_GROUPS = 10
export const isGroup = (value: unknown): value is string =>
  typeof value === "string" && GROUP.test(value)
export const isLevel = (value: unknown): value is ErrorLevel =>
  (ERROR_LEVELS as readonly unknown[]).includes(value)

const LEVEL_BY_CATEGORY: Readonly<Record<string, ErrorLevel>> = {
  validation: "info",
  cancellation: "info",
  "not-found": "info",
  conflict: "warning",
  "rate-limit": "warning",
  timeout: "warning",
  network: "warning",
  unavailable: "warning",
  authorization: "warning",
  authentication: "warning",
  payment: "warning",
  integrity: "warning",
}
/** The level used when a definition names none: what a person did wrong is info, a likely transient problem is warning, the rest is error. `fatal` is always chosen by the owner. */
function defaultLevel(category: string, action: TroubleshootingAction | undefined): ErrorLevel {
  if (action === "fix-input") return "info"
  return (ownRead(LEVEL_BY_CATEGORY, category) as ErrorLevel | undefined) ?? "error"
}
const ALIAS = /^[A-Za-z][A-Za-z0-9_./:-]{0,95}$/

/** True for a string that is a valid i18n message id: printable text of 1 to 500 characters with no control characters or outer whitespace. */
export const isMessageId = (value: unknown): value is string =>
  typeof value === "string" && MESSAGE_ID.test(value)
export const isTroubleshootingAction = (value: unknown): value is TroubleshootingAction =>
  (TROUBLESHOOTING_ACTIONS as readonly unknown[]).includes(value)

const MAX_NAMESPACE = 32
const MAX_CODE = 64

export function isCategory(value: unknown): value is ErrorCategory | CustomCategory {
  return typeof value === "string" && (CATEGORY.test(value) || CUSTOM_CATEGORY.test(value))
}

export function isValidIdentity(value: unknown): value is ErrorIdentity {
  if (typeof value !== "object" || value === null) return false
  const { namespace, code, version } = ownView(value) as {
    namespace?: unknown
    code?: unknown
    version?: unknown
  }
  if (typeof namespace !== "string" || typeof code !== "string") return false
  if (!Number.isSafeInteger(version) || (version as number) < 1) return false
  // The length limits run first, so an oversized namespace is never copied into the prefix.
  return (
    isCodeSegments(namespace, code.slice(namespace.length + 1)) && code.startsWith(`${namespace}.`)
  )
}

export function isValidRetry(value: unknown): value is RetryMetadata {
  value = ownView(value)
  if (typeof value !== "object" || value === null) return false
  const { retryable, retryAfterMs, reason } = value as {
    retryable?: unknown
    retryAfterMs?: unknown
    reason?: unknown
  }
  if (retryable !== true && retryable !== false && retryable !== "unknown") return false
  if (
    retryAfterMs !== undefined &&
    (!Number.isFinite(retryAfterMs) || (retryAfterMs as number) < 0)
  )
    return false
  if (
    reason !== undefined &&
    (typeof reason !== "string" || reason.length > 100 || !/^[a-z0-9][a-z0-9._-]*$/.test(reason))
  )
    return false
  return true
}

/** The fields every definition input has, whatever its audience. */
interface CommonDefinitionInput<Ns extends string, Code extends string> {
  /** Upper-case package or product name, up to 32 characters, such as `PAYMENT`. */
  readonly namespace: Ns
  /** Upper-case code within the namespace, up to 64 characters, such as `INSUFFICIENT_FUNDS`. */
  readonly code: Code
  /**
   * The version of this definition. Raise it when the meaning of the error changes.
   * @defaultValue 1
   */
  readonly version?: number
  /** What kind of failure this is. Use a built-in category or a custom `prefix:name` one. */
  readonly category: ErrorCategory | CustomCategory
  /**
   * The i18n key, at most 500 characters.
   * @defaultValue The lower-cased identity, for example `payment.insufficient_funds`.
   */
  readonly messageId?: string
  /**
   * How serious it is for the people running the system.
   * @defaultValue Derived from the category and next step: `info` for fix-input, validation, cancellation and not-found, `warning` for likely transient or access problems, otherwise `error`.
   */
  readonly level?: ErrorLevel
  /**
   * Groups for dashboards, `package` or `package:feature`; lower case. A package names its own, and consumers add more.
   * @defaultValue No groups.
   */
  readonly groups?: readonly string[]
  /**
   * A second, older code this error is also known by, for example `result/invalid-input`. Normalizing a value whose `code` is the alias finds this definition.
   * @defaultValue No alias.
   */
  readonly alias?: string
  /**
   * A template for `diagnostics.message`, filled from the redacted metadata, then the redacted parameters, like
   * `public.message`. Shown only in diagnostics, never to the client.
   * @defaultValue No developer message.
   */
  readonly developerMessage?: string
  /**
   * What a developer does to fix this error, in plain words. A template filled like `developerMessage`. Shown only in
   * diagnostics, never to the client.
   * @defaultValue No fix text.
   */
  readonly developerFix?: string
  /**
   * A page that explains the error, for developers.
   * @defaultValue No link.
   */
  readonly docs?: string
  /**
   * A note for translators: where the text appears and what its parameters mean.
   * @defaultValue No note.
   */
  readonly context?: string
  /**
   * A page title for the error report.
   * @defaultValue No title.
   */
  readonly title?: string
  /**
   * A one-paragraph summary for the error report.
   * @defaultValue No summary.
   */
  readonly summary?: string
  /**
   * The first package version that emits this error, for the error report.
   * @defaultValue No version.
   */
  readonly since?: string
  /**
   * The HTTP status the owner suggests, an integer from 100 to 599. Applied only through `httpStatusFrom`.
   * @defaultValue No status.
   */
  readonly httpStatus?: number
  /**
   * Where the error shows up for the package's users. Documentation only; used by the error report.
   * @defaultValue `["thrown", "returned", "experienced"]`
   */
  readonly surfaces?: readonly ("thrown" | "returned" | "experienced")[]
  /**
   * The values this error may carry publicly, each with its type. A value that is not declared here, or does not fit
   * its declaration, stays out of the public data.
   * @defaultValue No parameters.
   */
  readonly parameters?: Readonly<Record<string, ParameterSpec>>
  /**
   * Whether and when a caller may retry.
   * @defaultValue `{ retryable: "unknown" }`
   */
  readonly retry?: RetryMetadata
  /**
   * Marks the definition as deprecated and says what replaces it.
   * @defaultValue Not deprecated.
   */
  readonly deprecated?: DeprecationInfo
  /**
   * Who owns this definition, for example a package or team name.
   * @defaultValue No owner.
   */
  readonly owner?: string
  /**
   * When set, only these diagnostic metadata keys are kept for this error.
   * @defaultValue All metadata keys are kept.
   */
  readonly diagnosticMetadataKeys?: readonly string[]
}

/** What the reader can do, in plain words. */
interface TroubleshootingInput {
  /** The default-language advice. */
  readonly text: string
  /** The kind of next step, so a client can offer a matching button. */
  readonly action: TroubleshootingAction
  /**
   * The i18n key for `text`.
   * @defaultValue `<messageId>.troubleshooting`
   */
  readonly id?: string
}

/**
 * What an author writes to declare one error.
 * Pass it to `defineError`. Optional fields get the defaults noted on each property.
 *
 * With `audience: "maintainer"` the error needs no public text: a generic sentence is used, and the error publishes no
 * values: `init.parameters` and `init.fields` move to `diagnostics.metadata`.
 */
export type ErrorDefinitionInput<
  Ns extends string = string,
  Code extends string = string,
> = CommonDefinitionInput<Ns, Code> &
  (
    | {
        /**
         * Who the text is for.
         * @defaultValue "user"
         */
        readonly audience?: "user"
        /** Safe default-language (English) message. Written by the owner, never taken from a thrown value. */
        readonly publicMessage: string
        /**
         * What the reader can do, in plain words, or `null` when there is nothing for them to do. The text is the
         * default-language value of `id` (default `<messageId>.troubleshooting`).
         */
        readonly troubleshooting: TroubleshootingInput | null
      }
    | {
        /** Only the maintainer reads the details: the error publishes no values and a generic sentence. */
        readonly audience: "maintainer"
        /** @defaultValue "Something went wrong on our side." */
        readonly publicMessage?: string
        /** @defaultValue null, so the reader is offered no next step. */
        readonly troubleshooting?: TroubleshootingInput | null
      }
  )

/**
 * Per-occurrence data for `ErrorDefinition.create`.
 * Every field is optional and is attached to the thrown error as an own data property.
 */
export interface ErrorInit {
  /**
   * The underlying error, set as the standard `cause`.
   * @defaultValue No cause.
   */
  readonly cause?: unknown
  /**
   * Values for the parameters the definition declares. A value is filled into the message once and never read for
   * placeholders or escapes.
   * @defaultValue None.
   */
  readonly parameters?: Readonly<Record<string, unknown>>
  /**
   * The failing fields. A path segment that is not an identifier or an array index is published as `"?"`, and a code
   * outside `PROBLEM_CODES` as `"invalid"`.
   * @defaultValue None.
   */
  readonly fields?: readonly PublicFieldProblem[]
  /**
   * Extra facts about this occurrence, kept in `diagnostics.metadata`. They never reach a client.
   * @defaultValue None.
   */
  readonly details?: Readonly<Record<string, unknown>>
  /**
   * Extra diagnostic facts about this occurrence. They never reach a client.
   * @defaultValue None.
   */
  readonly metadata?: Readonly<Record<string, unknown>>
  /**
   * A developer instruction specific to this occurrence; replaces the definition's `developerFix` in diagnostics.
   * @defaultValue None.
   */
  readonly fix?: string
  /**
   * Retry advice for this occurrence; replaces the definition's.
   * @defaultValue The definition's `retry`.
   */
  readonly retry?: RetryMetadata
  /**
   * Sibling failures, such as every wrong entry of a configuration, kept as the error's aggregate. Pass errors this
   * library built.
   * @defaultValue None.
   */
  readonly aggregate?: readonly NormalizedError[]
}

/**
 * A frozen, validated error declaration made by `defineError`.
 * Parsers return it, and `create` builds throwable errors from it. Objects not made by `defineError` are rejected.
 */
export interface ErrorDefinition<Ns extends string = string, Code extends string = string> {
  /** The namespace, full code (`NAMESPACE.CODE`) and version. */
  readonly identity: ErrorIdentity<`${Ns}.${Code}`>
  /** The namespace, such as `PAYMENT`. */
  readonly namespace: Ns
  /** The code without the namespace, such as `INSUFFICIENT_FUNDS`. */
  readonly shortCode: Code
  /** What kind of failure this is. */
  readonly category: ErrorCategory | CustomCategory
  /** Who the text is for. A maintainer error publishes no values. */
  readonly audience: "user" | "maintainer"
  /** The safe default-language message. */
  readonly publicMessage: string
  /** The i18n key for the message. */
  readonly messageId: string
  /** What the reader can do. Absent when there is nothing for them to do. */
  readonly troubleshooting?: {
    /** The i18n key for `text`. */
    readonly id: string
    /** The default-language advice. */
    readonly text: string
    /** The kind of next step. */
    readonly action: TroubleshootingAction
  }
  /** A note for translators. */
  readonly context?: string
  /** A template for `diagnostics.message`. Diagnostics only. */
  readonly developerMessage?: string
  /** What a developer does to fix this error. Diagnostics only. */
  readonly developerFix?: string
  /** A page title for the error report. */
  readonly title?: string
  /** A one-paragraph summary for the error report. */
  readonly summary?: string
  /** The first package version that emits this error. */
  readonly since?: string
  /** The status the owner suggests; applied only through `httpStatusFrom`. */
  readonly httpStatus?: number
  /** A page that explains the error. */
  readonly docs?: string
  /** An older code this error is also known by. */
  readonly alias?: string
  /** How serious it is for the people running the system. */
  readonly level: ErrorLevel
  /** Dashboard groups, de-duplicated. */
  readonly groups: readonly string[]
  /** Where the error shows up for the package's users. */
  readonly surfaces: readonly ("thrown" | "returned" | "experienced")[]
  /** The parameters this error may carry publicly, by name. */
  readonly parameters: Readonly<Record<string, ParameterSpec>>
  /** Default retry advice. */
  readonly retry: RetryMetadata
  /** Deprecation notice, when the definition is deprecated. */
  readonly deprecated?: DeprecationInfo
  /** Who owns the definition. */
  readonly owner?: string
  /** When set, only these diagnostic metadata keys are kept. */
  readonly diagnosticMetadataKeys?: readonly string[]
  /** Builds a throwable `Error` that carries this identity as own data properties. */
  create(init?: ErrorInit): Error
}

/** The mark `defineError` sets. A registry symbol, so another copy of the package (the CommonJS build) reads it too. */
const DEFINITION = Symbol.for("error-cap.definition")

/**
 * True for a definition made by `defineError` in any copy of this package: the mark and the shape every definition
 * has. A plain object or a spread copy has no mark.
 */
export function isErrorDefinition(value: unknown): value is ErrorDefinition {
  try {
    // `null` passes this test and then makes `Reflect.get` throw, which also answers false.
    if (typeof value !== "object") return false
    const d = value as Partial<ErrorDefinition>
    return (
      Reflect.get(value as object, DEFINITION) === true &&
      isValidIdentity(d.identity) &&
      typeof d.create === "function" &&
      typeof d.publicMessage === "string" &&
      typeof d.messageId === "string" &&
      typeof d.parameters === "object" &&
      d.parameters !== null &&
      !Array.isArray(d.parameters) &&
      isCategory(d.category)
    )
  } catch {
    return false
  }
}

/** True when both halves of a code follow the grammar and its length limits. */
export function isCodeSegments(namespace: string, code: string): boolean {
  return (
    namespace.length <= MAX_NAMESPACE &&
    code.length <= MAX_CODE &&
    SEGMENT.test(namespace) &&
    SEGMENT.test(code)
  )
}

function assertIdentityFields(input: {
  readonly namespace: unknown
  readonly code: unknown
  readonly version: number
}): void {
  if (
    typeof input.namespace !== "string" ||
    input.namespace.length > MAX_NAMESPACE ||
    !SEGMENT.test(input.namespace)
  ) {
    throw new TypeError(
      `Invalid namespace "${String(input.namespace)}". Use upper-case letters, digits and underscores.`,
    )
  }
  if (typeof input.code !== "string" || input.code.length > MAX_CODE || !SEGMENT.test(input.code)) {
    throw new TypeError(
      `Invalid code "${String(input.code)}". Use upper-case letters, digits and underscores.`,
    )
  }
  if (!Number.isSafeInteger(input.version) || input.version < 1)
    throw new TypeError("version must be a positive integer.")
}

function assertDescriptiveFields(input: {
  readonly category: unknown
  readonly publicMessage: unknown
  readonly retry: unknown
}): void {
  if (!isCategory(input.category))
    throw new TypeError(`Invalid category "${String(input.category)}".`)
  if (
    typeof input.publicMessage !== "string" ||
    input.publicMessage === "" ||
    input.publicMessage.length > 500
  ) {
    throw new TypeError("publicMessage must be a non-empty string of at most 500 characters.")
  }
  if (!isValidRetry(input.retry)) throw new TypeError("Invalid retry metadata.")
}

const MAINTAINER_MESSAGE = "Something went wrong on our side."
const MAINTAINER_MESSAGE_ID = "core.maintainer_only"

/** Checks the optional text and status fields. */
function assertOptionalText(input: {
  readonly developerMessage?: unknown
  readonly title?: unknown
  readonly summary?: unknown
  readonly since?: unknown
  readonly httpStatus?: unknown
}): void {
  for (const name of ["developerMessage", "title", "summary", "since"] as const) {
    const value = input[name]
    if (value !== undefined && (typeof value !== "string" || value === "" || value.length > 2000))
      throw new TypeError(`${name} must be a non-empty string of at most 2000 characters.`)
  }
  const { httpStatus } = input
  if (
    httpStatus !== undefined &&
    (!Number.isInteger(httpStatus) || (httpStatus as number) < 100 || (httpStatus as number) > 599)
  )
    throw new TypeError("httpStatus must be an integer from 100 to 599.")
}

/** A public message is filled from the declared parameters only, so a placeholder of another name could never be filled. */
function assertPlaceholdersDeclared(
  publicMessage: string,
  parameters: Readonly<Record<string, ParameterSpec>>,
): void {
  for (const name of placeholderNames(publicMessage))
    if (!Object.prototype.hasOwnProperty.call(parameters, name))
      throw new RangeError(
        `publicMessage names the placeholder {${name}}, which is not in parameters. Declare it in parameters or write {{ and }} for literal braces.`,
      )
}

const MAX_TEXT_LENGTH = 2000
const MAX_ENUM_VALUES = 100
const UNSAFE_NAMES = new Set(["constructor", "prototype"])

const isShortText = (value: unknown, max: number): boolean =>
  typeof value === "string" && value !== "" && value.length <= max

/** A frozen copy of a numeric spec, or undefined when a bound is not a finite number or min is over max. */
function numericSpec(
  type: "integer" | "number",
  min: unknown,
  max: unknown,
): ParameterSpec | undefined {
  for (const bound of [min, max])
    if (bound !== undefined && !Number.isFinite(bound)) return undefined
  // A comparison with an absent bound is false.
  if ((min as number) > (max as number)) return undefined
  return {
    type,
    ...(min !== undefined ? { min: min as number } : {}),
    ...(max !== undefined ? { max: max as number } : {}),
  }
}

/** A frozen copy of one parameter spec, or undefined when it is not one. */
function copySpec(spec: unknown): ParameterSpec | undefined {
  const s = ownView(Object(spec)) as Record<string, unknown>
  const type = s["type"]
  if (type === "boolean" || type === "date") return { type }
  if (type === "integer" || type === "number") return numericSpec(type, s["min"], s["max"])
  if (type === "enum") {
    const values = s["values"]
    return Array.isArray(values) &&
      values.length > 0 &&
      values.length <= MAX_ENUM_VALUES &&
      values.every((v) => isShortText(v, MAX_TEXT_LENGTH))
      ? { type, values: Object.freeze([...(values as string[])]) }
      : undefined
  }
  if (type !== "text" || !isShortText(s["reason"], 500)) return undefined
  const maxLength = s["maxLength"]
  if (maxLength === undefined) return { type, reason: s["reason"] as string }
  return Number.isInteger(maxLength) &&
    (maxLength as number) >= 1 &&
    (maxLength as number) <= MAX_TEXT_LENGTH
    ? { type, reason: s["reason"] as string, maxLength: maxLength as number }
    : undefined
}

/** A frozen copy of the declared parameters. Throws `TypeError` for a name or a spec that is not valid. */
function copyParameters(input: unknown): Readonly<Record<string, ParameterSpec>> {
  if (typeof input !== "object" || Array.isArray(input))
    throw new TypeError('parameters must be an object like { count: { type: "integer" } }.')
  const out: Record<string, ParameterSpec> = {}
  for (const [name, given] of Object.entries(input as object)) {
    if (!PARAM.test(name) || UNSAFE_NAMES.has(name))
      throw new TypeError(`Invalid parameter name "${name}".`)
    const spec = copySpec(given)
    if (spec === undefined)
      throw new TypeError(
        `Invalid spec for parameter "${name}". Use boolean, integer, number, date, enum with values, or text with a reason.`,
      )
    out[name] = Object.freeze(spec)
  }
  return Object.freeze(out)
}

function buildTroubleshooting(
  source: ErrorDefinitionInput["troubleshooting"] | undefined,
  messageId: string,
): ErrorDefinition["troubleshooting"] {
  if (source === undefined)
    throw new TypeError(
      "troubleshooting is required: give { text, action } or null when the reader can do nothing.",
    )
  if (source === null) return undefined
  const { text, action } = source
  const id = ownView(source).id ?? `${messageId}.troubleshooting`
  if (typeof text !== "string" || text === "" || text.length > 500)
    throw new TypeError(
      "troubleshooting.text must be a non-empty string of at most 500 characters.",
    )
  if (!isTroubleshootingAction(action))
    throw new TypeError(`Invalid troubleshooting action "${String(action)}".`)
  if (!MESSAGE_ID.test(id)) throw new TypeError(`Invalid troubleshooting id "${id}".`)
  return Object.freeze({ id, text, action })
}

function assertClassification(
  input: { readonly alias?: string },
  level: unknown,
  groups: readonly string[],
): void {
  if (!ALIAS.test(input.alias ?? "none")) throw new TypeError(`Invalid alias "${input.alias}".`)
  if (!isLevel(level)) throw new TypeError(`Invalid level "${String(level)}".`)
  if (groups.length > MAX_GROUPS || groups.some((g) => !isGroup(g)))
    throw new TypeError('groups must be at most 10 names like "payments" or "payments:refunds".')
}

type OptionalDocumentation = Pick<
  ErrorDefinition,
  | "context"
  | "developerMessage"
  | "developerFix"
  | "docs"
  | "alias"
  | "title"
  | "summary"
  | "since"
  | "httpStatus"
>
type OptionalOwnership = Pick<ErrorDefinition, "deprecated" | "owner" | "diagnosticMetadataKeys">

/** Copies only the documentation fields the author set, so absent ones stay absent. */
function documentationFields(input: ErrorDefinitionInput): OptionalDocumentation {
  return {
    ...(input.context !== undefined ? { context: input.context } : {}),
    ...(input.developerMessage !== undefined ? { developerMessage: input.developerMessage } : {}),
    ...(input.developerFix !== undefined ? { developerFix: input.developerFix } : {}),
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.summary !== undefined ? { summary: input.summary } : {}),
    ...(input.since !== undefined ? { since: input.since } : {}),
    ...(input.httpStatus !== undefined ? { httpStatus: input.httpStatus } : {}),
    ...(input.docs !== undefined ? { docs: input.docs } : {}),
    ...(input.alias !== undefined ? { alias: input.alias } : {}),
  }
}

// Without this, the first stack frame is the factory below, so every error of a definition has the same origin
// whenever error-cap is not under node_modules, as in a bundle or a linked workspace.
function startStackAtCaller(error: Error, factory: (init?: ErrorInit) => Error): void {
  const host = Error as { captureStackTrace?: (target: object, above: unknown) => void }
  host.captureStackTrace?.(error, factory)
}

/** Copies only the ownership fields the author set, freezing the ones that are objects. */
function ownershipFields(input: ErrorDefinitionInput): OptionalOwnership {
  return {
    ...(input.deprecated !== undefined
      ? { deprecated: Object.freeze({ ...input.deprecated }) }
      : {}),
    ...(input.owner !== undefined ? { owner: input.owner } : {}),
    ...(input.diagnosticMetadataKeys !== undefined
      ? { diagnosticMetadataKeys: Object.freeze([...input.diagnosticMetadataKeys]) }
      : {}),
  }
}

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
export function defineError<Ns extends string, Code extends string>(
  input: ErrorDefinitionInput<Ns, Code>,
): ErrorDefinition<Ns, Code> {
  input = ownView(input)
  const version = input.version ?? 1
  assertIdentityFields({ namespace: input.namespace, code: input.code, version })
  const retry = input.retry ?? { retryable: "unknown" }
  const audience = input.audience ?? "user"
  if (audience !== "user" && audience !== "maintainer")
    throw new TypeError(`Invalid audience "${String(audience)}".`)
  const publicMessage = input.publicMessage ?? MAINTAINER_MESSAGE
  assertDescriptiveFields({ category: input.category, publicMessage, retry })
  assertOptionalText(input)
  const parameters = copyParameters(input.parameters ?? {})
  assertPlaceholdersDeclared(publicMessage, parameters)
  const messageId =
    input.messageId ??
    (input.publicMessage === undefined
      ? MAINTAINER_MESSAGE_ID
      : `${input.namespace}.${input.code}`.toLowerCase())
  if (!MESSAGE_ID.test(messageId)) throw new TypeError(`Invalid messageId "${messageId}".`)
  const troubleshooting = buildTroubleshooting(
    input.troubleshooting === undefined && audience === "maintainer" ? null : input.troubleshooting,
    messageId,
  )
  const level = input.level ?? defaultLevel(input.category, input.troubleshooting?.action)
  const groups = [...(input.groups ?? [])]
  assertClassification(input, level, groups)
  const codeText: `${Ns}.${Code}` = `${input.namespace}.${input.code}`
  const identity: ErrorIdentity<`${Ns}.${Code}`> = Object.freeze({
    namespace: input.namespace,
    code: codeText,
    version,
  })
  const definition: ErrorDefinition<Ns, Code> = {
    identity,
    namespace: input.namespace,
    shortCode: input.code,
    category: input.category,
    audience,
    publicMessage,
    messageId,
    ...(troubleshooting !== undefined ? { troubleshooting } : {}),
    ...documentationFields(input),
    level,
    groups: Object.freeze([...new Set(groups)]),
    surfaces: Object.freeze([...(input.surfaces ?? ["thrown", "returned", "experienced"])]),
    parameters,
    retry: Object.freeze({ ...retry }),
    ...ownershipFields(input),
    create: function create(init: ErrorInit = {}): Error {
      init = ownView(init)
      const error = new Error(publicMessage)
      // The same own, non-enumerable property the `cause` option makes, set directly so ES2020 engines have it too.
      if (init.cause !== undefined)
        define(error, "cause", {
          value: init.cause,
          writable: true,
          configurable: true,
          enumerable: false,
        })
      startStackAtCaller(error, create)
      const fields: [string, unknown][] = [["identity", identity]]
      // A maintainer error publishes no values, so what the caller gave goes to the server-side metadata.
      const open = audience === "user"
      const metadata = open
        ? init.metadata
        : {
            ...init.metadata,
            ...init.details,
            ...init.parameters,
            ...(init.fields === undefined ? {} : { fields: init.fields }),
          }
      if (open && init.parameters !== undefined) fields.push(["parameters", init.parameters])
      if (open && init.fields !== undefined) fields.push(["fields", init.fields])
      if (open && init.details !== undefined) fields.push(["details", init.details])
      if (metadata !== undefined) fields.push(["metadata", metadata])
      if (init.retry !== undefined) fields.push(["retry", init.retry])
      if (init.aggregate !== undefined) fields.push(["errors", init.aggregate])
      if (init.fix !== undefined) fields.push(["fix", init.fix])
      for (const [key, value] of fields)
        define(error, key, {
          value,
          enumerable: true,
          writable: false,
          configurable: true,
        })
      define(error, CREATED, { value: true, enumerable: false })
      return error
    },
  }
  define(definition, DEFINITION, { value: true, enumerable: false })
  return Object.freeze(definition)
}

/**
 * A frozen set of definitions for one namespace, made by `defineErrorCatalog`.
 * Pass it to the `definitions` option so its errors resolve.
 */
export interface ErrorCatalog<
  Ns extends string,
  E extends Readonly<Record<string, ErrorDefinition>>,
> {
  /** The namespace every entry belongs to. */
  readonly namespace: Ns
  /** The definitions keyed by their short code. */
  readonly errors: E
  /** The same definitions as a list. */
  readonly definitions: readonly ErrorDefinition[]
}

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
export function defineErrorCatalog<
  Ns extends string,
  E extends Readonly<Record<string, ErrorDefinition>>,
>(input: { readonly namespace: Ns; readonly errors: E }): ErrorCatalog<Ns, E> {
  input = ownView(input)
  const definitions: ErrorDefinition[] = []
  for (const key of Object.keys(input.errors)) {
    const definition = input.errors[key]
    if (!isErrorDefinition(definition))
      throw new TypeError(`Catalog entry "${key}" was not created by defineError.`)
    if (definition.namespace !== input.namespace)
      throw new TypeError(`Catalog "${input.namespace}" cannot hold "${definition.identity.code}".`)
    if (definition.shortCode !== key)
      throw new TypeError(
        `Catalog key "${key}" must equal the definition code "${definition.shortCode}".`,
      )
    definitions.push(definition)
  }
  return Object.freeze({
    namespace: input.namespace,
    errors: Object.freeze({ ...input.errors }),
    definitions: Object.freeze(definitions),
  })
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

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
export function defineErrors<
  Ns extends string,
  I extends Readonly<Record<string, DistributiveOmit<ErrorDefinitionInput, "namespace" | "code">>>,
>(input: {
  readonly namespace: Ns
  readonly docsBase?: string
  readonly groups?: readonly string[]
  readonly owner?: string
  readonly errors: I
}): ErrorCatalog<Ns, { readonly [K in keyof I]: ErrorDefinition<Ns, K & string> }> {
  input = ownView(input)
  const made: Record<string, ErrorDefinition> = {}
  for (const code of Object.keys(input.errors)) {
    const entry = ownView(input.errors[code]) as DistributiveOmit<
      ErrorDefinitionInput,
      "namespace" | "code"
    >
    const docs =
      entry.docs ??
      (input.docsBase !== undefined
        ? `${input.docsBase.replace(/\/+$/, "")}/${input.namespace}.${code}`
        : undefined)
    made[code] = defineError({
      ...entry,
      namespace: input.namespace,
      code,
      ...(docs !== undefined ? { docs } : {}),
      ...(entry.groups === undefined && input.groups !== undefined ? { groups: input.groups } : {}),
      ...(entry.owner === undefined && input.owner !== undefined ? { owner: input.owner } : {}),
    } as ErrorDefinitionInput)
  }
  return defineErrorCatalog({ namespace: input.namespace, errors: made }) as never
}

/** Looks up registered definitions by code, alias and version. Each normalizer owns one, and it always includes the `CORE` definitions. */
export class DefinitionRegistry {
  // Declared without an initializer and set in the constructor, so the build keeps no class-field helper.
  declare private readonly byCode: Map<string, Map<number, ErrorDefinition>>
  declare private readonly byAlias: Map<string, ErrorDefinition>
  constructor(
    sources: readonly (
      ErrorDefinition | { readonly definitions: readonly ErrorDefinition[] }
    )[] = [],
  ) {
    this.byCode = new Map<string, Map<number, ErrorDefinition>>()
    this.byAlias = new Map<string, ErrorDefinition>()
    // The core definitions are always known, so errors created from them resolve in every instance.
    for (const core of Object.values(coreErrors)) this.add(core)
    for (const source of sources) {
      if (isErrorDefinition(source)) this.add(source)
      else for (const definition of ownView(source).definitions) this.add(definition)
    }
  }
  private add(definition: ErrorDefinition): void {
    if (!isErrorDefinition(definition))
      throw new TypeError("Only definitions created by defineError can be registered.")
    const versions = this.byCode.get(definition.identity.code) ?? new Map<number, ErrorDefinition>()
    const held = versions.get(definition.identity.version)
    // `held` is looked up by the code and version of `definition`, so only the owner is left to compare.
    if (
      ownRead(definition, "owner") === "error-cap" &&
      (Object.values(coreErrors) as (ErrorDefinition | undefined)[]).includes(held)
    )
      return // a core definition passed again, perhaps from another copy of the package
    if (versions.has(definition.identity.version))
      throw new TypeError(
        `Duplicate definition ${definition.identity.code}@${definition.identity.version}.`,
      )
    const alias = ownRead(definition, "alias") as string | undefined
    if (alias !== undefined) {
      const holder = this.byAlias.get(alias)
      if (holder !== undefined && holder.identity.code !== definition.identity.code)
        throw new TypeError(`Alias "${alias}" is already used by ${holder.identity.code}.`)
      const newest = Math.max(definition.identity.version, holder?.identity.version ?? 0)
      if (newest === definition.identity.version) this.byAlias.set(alias, definition)
    }
    versions.set(definition.identity.version, definition)
    this.byCode.set(definition.identity.code, versions)
  }
  /**
   * Exact version when given, otherwise the highest registered version. A code may also be an alias, which finds
   * the newest version that declares it.
   * @param code - The full code or an alias.
   * @param version - The version to find.
   * @returns The definition, or undefined when none matches.
   */
  find(code: string, version?: number): ErrorDefinition | undefined {
    const aliased = this.byAlias.get(code)
    if (aliased !== undefined && !this.byCode.has(code))
      return version === undefined ? aliased : this.find(aliased.identity.code, version)
    const versions = this.byCode.get(code)
    if (versions === undefined) return undefined
    if (version !== undefined) return versions.get(version)
    return versions.get([...versions.keys()].reduce((a, b) => Math.max(a, b)))
  }
}

/** Something that supplies definitions: one definition, or a catalog or any object with a `definitions` list. */
export type DefinitionSource =
  | ErrorDefinition
  | {
      /** The definitions this source supplies. */
      readonly definitions: readonly ErrorDefinition[]
    }

/** The page that explains each error of this package, by code. */
export const ERROR_DOCS_BASE = "https://maverickcer.github.io/error-cap/errors"

/** Nothing recognized the thrown value. Also the fallback when inspection fails. */
export const CORE_UNKNOWN = defineError({
  namespace: "CORE",
  code: "UNKNOWN",
  docs: `${ERROR_DOCS_BASE}/CORE.UNKNOWN`,
  developerFix:
    "Read diagnostics.thrownType and originalCode, then register a definition or a parser for this failure so it gets its own code.",
  httpStatus: 500,
  category: "unknown",
  publicMessage: "An unexpected error occurred.",
  troubleshooting: {
    text: "We are having trouble completing that. Try again later. If it keeps happening, contact support.",
    action: "retry-later",
  },
  retry: { retryable: "unknown" },
  owner: "error-cap",
})
/** The operation was cancelled, for example by an abort signal. */
export const CORE_CANCELLED = defineError({
  namespace: "CORE",
  code: "CANCELLED",
  docs: `${ERROR_DOCS_BASE}/CORE.CANCELLED`,
  developerFix:
    "Nothing to fix when the caller aborted on purpose. Otherwise find which signal fired and why.",
  httpStatus: 500,
  category: "cancellation",
  publicMessage: "The operation was cancelled.",
  troubleshooting: { text: "Start the action again if you still want it.", action: "retry" },
  retry: { retryable: "unknown" },
  owner: "error-cap",
})
/** The operation took longer than its time limit. */
export const CORE_TIMEOUT = defineError({
  namespace: "CORE",
  code: "TIMEOUT",
  docs: `${ERROR_DOCS_BASE}/CORE.TIMEOUT`,
  developerFix: "Raise timeoutMs when the work is slow on purpose, or find what the work waits on.",
  httpStatus: 504,
  category: "timeout",
  publicMessage: "The operation timed out.",
  troubleshooting: {
    text: "It took too long. Check your connection and try again.",
    action: "check-connection",
  },
  retry: { retryable: "unknown" },
  owner: "error-cap",
})
/** A serialized error could not be read back. */
export const CORE_DESERIALIZATION_FAILED = defineError({
  namespace: "CORE",
  code: "DESERIALIZATION_FAILED",
  docs: `${ERROR_DOCS_BASE}/CORE.DESERIALIZATION_FAILED`,
  developerFix:
    "Check that the payload came from serializeError and was not cut or changed on the way. diagnostics.message names the first problem.",
  httpStatus: 500,
  category: "serialization",
  publicMessage: "The error could not be read.",
  troubleshooting: {
    text: "Something went wrong and the details could not be shown. Try again later.",
    action: "retry-later",
  },
  retry: { retryable: false },
  owner: "error-cap",
})
/** A serialized error uses a schema version this package does not support. */
export const CORE_UNSUPPORTED_SCHEMA = defineError({
  namespace: "CORE",
  code: "UNSUPPORTED_SCHEMA",
  docs: `${ERROR_DOCS_BASE}/CORE.UNSUPPORTED_SCHEMA`,
  developerFix:
    "Upgrade the reader of this payload: the sender writes a newer schema version than READABLE_SCHEMA_VERSIONS lists.",
  httpStatus: 500,
  category: "serialization",
  publicMessage: "The error uses an unsupported schema version.",
  troubleshooting: {
    text: "Something went wrong and the details could not be shown. Try again later.",
    action: "retry-later",
  },
  retry: { retryable: false },
  owner: "error-cap",
})

/** The caller gave the library input it cannot use, so the request could not start. */
export const CORE_INVALID_INPUT = defineError({
  namespace: "CORE",
  code: "INVALID_INPUT",
  docs: `${ERROR_DOCS_BASE}/CORE.INVALID_INPUT`,
  developerFix: "Read diagnostics.metadata.parameter and expected, then fix the call.",
  httpStatus: 400,
  category: "runtime",
  publicMessage: "The request could not be started.",
  troubleshooting: {
    text: "Something went wrong on our side. Try again later. If it keeps happening, contact support.",
    action: "contact-support",
  },
  retry: { retryable: false },
  owner: "error-cap",
})
/** The current runtime lacks a feature the call needs. */
export const CORE_UNSUPPORTED_RUNTIME = defineError({
  namespace: "CORE",
  code: "UNSUPPORTED_RUNTIME",
  docs: `${ERROR_DOCS_BASE}/CORE.UNSUPPORTED_RUNTIME`,
  developerFix:
    "Run on a runtime that has the feature named in diagnostics.metadata.feature, or leave out the option that needs it.",
  httpStatus: 500,
  category: "runtime",
  publicMessage: "This device or server cannot do that.",
  troubleshooting: {
    text: "Try again from a different browser or device. If it keeps happening, contact support.",
    action: "use-another-method",
  },
  retry: { retryable: false },
  owner: "error-cap",
})

/** A package reached a state its own code rules out. */
export const CORE_INTERNAL_DEFECT = defineError({
  namespace: "CORE",
  code: "INTERNAL_DEFECT",
  docs: `${ERROR_DOCS_BASE}/CORE.INTERNAL_DEFECT`,
  httpStatus: 500,
  category: "runtime",
  publicMessage: "Something went wrong on our side.",
  troubleshooting: {
    text: "Something went wrong on our side. Try again later. If it keeps happening, contact support.",
    action: "contact-support",
  },
  developerFix:
    "Report the code and cause to the package's maintainers; nothing in the call can fix it.",
  retry: { retryable: false },
  owner: "error-cap",
})

/** A handler you gave `match` threw. */
export const CORE_CALLBACK_FAILED = defineError({
  namespace: "CORE",
  code: "CALLBACK_FAILED",
  docs: `${ERROR_DOCS_BASE}/CORE.CALLBACK_FAILED`,
  developerFix:
    "A handler passed to match threw. Fix the handler; the type of what it threw is on the cause.",
  httpStatus: 500,
  category: "runtime",
  audience: "maintainer",
  retry: { retryable: false },
  owner: "error-cap",
})

/** The built-in `CORE` definitions, keyed by short code. Every normalizer knows them without registration. */
export const coreErrors = Object.freeze({
  /** `CORE.INVALID_INPUT`: The caller gave the library input it cannot use, so the request could not start. */
  INVALID_INPUT: CORE_INVALID_INPUT,
  /** `CORE.UNSUPPORTED_RUNTIME`: The current runtime lacks a feature the call needs. */
  UNSUPPORTED_RUNTIME: CORE_UNSUPPORTED_RUNTIME,
  /** `CORE.UNKNOWN`: Nothing recognized the thrown value. Also the fallback when inspection fails. */
  UNKNOWN: CORE_UNKNOWN,
  /** `CORE.CANCELLED`: The operation was cancelled, for example by an abort signal. */
  CANCELLED: CORE_CANCELLED,
  /** `CORE.TIMEOUT`: The operation took longer than its time limit. */
  TIMEOUT: CORE_TIMEOUT,
  /** `CORE.DESERIALIZATION_FAILED`: A serialized error could not be read back. */
  DESERIALIZATION_FAILED: CORE_DESERIALIZATION_FAILED,
  /** `CORE.UNSUPPORTED_SCHEMA`: A serialized error uses a schema version this package does not support. */
  UNSUPPORTED_SCHEMA: CORE_UNSUPPORTED_SCHEMA,
  /** `CORE.INTERNAL_DEFECT`: A package reached a state its own code rules out. */
  INTERNAL_DEFECT: CORE_INTERNAL_DEFECT,
  /** `CORE.CALLBACK_FAILED`: A handler you gave `match` threw. */
  CALLBACK_FAILED: CORE_CALLBACK_FAILED,
})
