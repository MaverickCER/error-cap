import {
  isBuiltError,
  isCreatedError,
  markBuilt,
  described,
  isData,
  ownView,
  ownRead,
  define,
} from "../built/index.js"
import { assemble } from "../build-error/index.js"
import { pickFields, pickParameters, type ShownValues } from "../public-data/index.js"
import { keepFrames } from "../frames/index.js"
import { fillPlaceholders } from "../fill/index.js"
import { parseContext } from "../context/index.js"
import { parseOrigin } from "../origin/index.js"
import {
  CORE_CANCELLED,
  CORE_TIMEOUT,
  CORE_UNKNOWN,
  DefinitionRegistry,
  isErrorDefinition,
  isValidIdentity,
  isValidRetry,
  isGroup,
  MAX_GROUPS,
  type DefinitionSource,
  type ErrorDefinition,
} from "../definitions/index.js"
import { resolveLimits, TRUNCATION_KINDS } from "../limits/index.js"
import {
  createParserRegistry,
  isParserRegistry,
  ParserRegistry,
  type ErrorParser,
  type ParserContext,
  type ParserResult,
} from "../parsers/index.js"
import { DEFAULT_REDACTION, containsSecret, type RedactionPolicy } from "../redaction/index.js"
import {
  cleanString,
  domExceptionKind,
  ignoreRejection,
  Collector,
  isObjectLike,
  newPass,
  readArray,
  readLength,
  readInheritedString,
  readNativeStack,
  readOwnData,
  toJsonRecord,
  type Pass,
} from "../safe/index.js"
import type {
  DiagnosticErrorData,
  ErrorContext,
  ErrorOrigin,
  JsonValue,
  NormalizedError,
  PublicErrorData,
  ResourceLimits,
  RetryMetadata,
} from "../types/index.js"

/** How much a normalizer keeps of what was thrown. */
export type DiagnosticsMode = "full" | "authored" | "off"

/** The schema version written to every normalized error as `schemaVersion`. It is `1`. */
export const SCHEMA_VERSION = 1

/**
 * Options for `createNormalizer` and `normalizeError`.
 * Every option is optional. Invalid values throw `TypeError` when the normalizer is created.
 */
export interface NormalizeOptions {
  /**
   * Overrides for the resource limits. Each value must be a positive safe integer.
   * @defaultValue The package default limits.
   */
  readonly limits?: Partial<ResourceLimits>
  /**
   * Extra redaction on top of the mandatory baseline.
   * @defaultValue The default redaction policy.
   */
  readonly redaction?: RedactionPolicy
  /**
   * Definitions to register besides the built-in `CORE` ones: single definitions or catalogs.
   * @defaultValue Only the `CORE` definitions.
   */
  readonly definitions?: readonly DefinitionSource[]
  /**
   * The parsers to run, as a shared registry or a list.
   * @defaultValue No parsers; built-in recognition and the unknown fallback still apply.
   */
  readonly parsers?: ParserRegistry | readonly ErrorParser[]
  /**
   * Use only the parser with this id. A call can override it. Throws `TypeError` at normalize time when no parser has this id.
   * @defaultValue All registered parsers run in priority order.
   */
  readonly parser?: string
  /**
   * Trusted, explicitly supplied context for the root error. Nothing is generated.
   * @defaultValue No context.
   */
  readonly context?: ErrorContext
  /**
   * Extra dashboard groups for every error this normalizer makes, or a function of the definition. Format `package` or `package:feature`.
   * @defaultValue No extra groups.
   */
  readonly groups?: readonly string[] | ((definition: ErrorDefinition) => readonly string[])
  /**
   * Keep stack traces in diagnostics. Diagnostics never reach public serialization. With "authored" the stack holds
   * frame lines only, never a message line.
   * @defaultValue true
   */
  readonly includeStack?: boolean
  /**
   * How much the diagnostics block holds.
   * "authored": only text your definitions and calls wrote, plus the thrown type, the code (only when it matches
   * `^[A-Za-z0-9_.:-]{1,64}$`), stack frame lines and the origin; no thrown message.
   * "full": the thrown message and values too, redacted on a best-effort basis.
   * "off": no diagnostics block.
   * @defaultValue "authored"
   */
  readonly diagnostics?: DiagnosticsMode
  /**
   * Callbacks for observing normalization. They cannot change the result.
   * @defaultValue No hooks.
   */
  readonly hooks?: NormalizeHooks
}

/** Observation callbacks for a normalizer. Each is optional, and a throw inside one is ignored. */
export interface NormalizeHooks {
  /** Called once with the finished root error. A throw is ignored. */
  readonly onNormalized?: (error: NormalizedError) => void
  /** Called when a parser throws or returns invalid output. A throw is ignored. */
  readonly onParserFailure?: (info: { readonly parserId: string }) => void
}

/** A reusable normalizer made by `createNormalizer`. It holds one set of limits, definitions and parsers. */
export interface Normalizer {
  /**
   * Turns any thrown value into a normalized error. Never throws for any input.
   * It throws `TypeError` only for a `call.parser` id that is not registered or an invalid `call.context`.
   * @param input - The value to normalize.
   * @param call - Per-call overrides for the context and the forced parser id.
   * @returns The frozen normalized error.
   */
  normalize(
    input: unknown,
    call?: { readonly context?: ErrorContext; readonly parser?: string },
  ): NormalizedError
  /** The resolved resource limits. */
  readonly limits: ResourceLimits
  /** The registered definitions, including the `CORE` ones. */
  readonly definitions: DefinitionRegistry
  /** The parser registry in use. */
  readonly parsers: ParserRegistry
}

interface State {
  readonly pass: Pass
  readonly candidates: readonly ErrorParser[]
  readonly definitions: DefinitionRegistry
  readonly includeStack: boolean
  /** Undefined when not given, which behaves as "authored": only "full" and "off" are compared. */
  readonly diagnostics: DiagnosticsMode | undefined
  readonly groups: NonNullable<NormalizeOptions["groups"]>
  readonly hooks: NormalizeHooks
}

interface BuiltinMatch {
  definition: ErrorDefinition
  parameters?: unknown
  fields?: unknown
  details?: unknown
  metadata?: unknown
  fix?: unknown
  retry?: unknown
}

const ISERROR = "isError"

/** The getter of an own `stack` accessor, read through the descriptor so nothing runs. */
const stackGetter = (value: unknown): unknown =>
  described(Reflect.getOwnPropertyDescriptor(value as object, "stack"), "get")

function isNativeError(value: unknown): boolean {
  try {
    const check = ownRead(Error, ISERROR) as ((candidate: unknown) => unknown) | undefined
    if (check !== undefined) return Reflect.apply(check, Error, [value]) === true
    // Without `Error.isError`, only a value carrying the engine's own `stack` getter is an error.
    const intrinsic = stackGetter(new Error())
    return intrinsic !== undefined && stackGetter(value) === intrinsic
  } catch {
    // Looking at the value threw, so it is not branded.
  }
  return false
}

/** Stands in for a hook that was not given. */
const unobserved = (): unknown => undefined

function typeName(value: unknown): string {
  return value === null ? "null" : typeof value
}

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
export function createNormalizer(options: NormalizeOptions = {}): Normalizer {
  options = ownView(options)
  const limits = resolveLimits(options.limits)
  const policy = options.redaction ?? DEFAULT_REDACTION
  if (
    Array.isArray(options.groups) &&
    (options.groups.length > MAX_GROUPS || options.groups.some((g) => !isGroup(g)))
  ) {
    throw new TypeError('groups must be at most 10 names like "payments" or "payments:refunds".')
  }
  const definitions = new DefinitionRegistry(options.definitions ?? [])
  const parsers = isParserRegistry(options.parsers)
    ? options.parsers
    : createParserRegistry(options.parsers ?? [])
  return {
    limits,
    definitions,
    parsers,
    normalize(input, called = {}) {
      const call = ownView(called)
      const snapshot = parsers.snapshot()
      const hooks: NormalizeHooks = options.hooks ?? {}
      const forced = call.parser ?? options.parser
      const candidates = forced === undefined ? snapshot : snapshot.filter((p) => p.id === forced)
      if (forced !== undefined && candidates.length === 0)
        throw new TypeError(`No parser registered with id "${forced}".`)
      const state: State = {
        pass: newPass(limits, policy),
        candidates,
        definitions,
        includeStack: options.includeStack ?? true,
        diagnostics: options.diagnostics,
        groups: options.groups ?? Array.of<string>(),
        hooks,
      }
      let root: NormalizedError
      try {
        root = normalizeNode(input, state, 0, new Set())
      } catch {
        const c = new Collector()
        c.add("inspection-failed")
        root = finish(CORE_UNKNOWN, {}, undefined, [], undefined, c)
      }
      const suppliedContext = call.context ?? options.context
      if (suppliedContext !== undefined) {
        const c = new Collector()
        const context = parseContext(suppliedContext, state.pass, c)
        if (context === undefined)
          throw new TypeError("Invalid context: use only known string fields and an ISO timestamp.")
        const cut = [...(ownView(root).truncated ?? []), ...c.records]
        root = Object.freeze(
          markBuilt({
            ...root,
            context,
            ...(cut.length > 0 ? { truncated: Object.freeze(cut) } : {}),
          }),
        )
      }
      try {
        const hook = ownView(hooks).onNormalized ?? unobserved
        ignoreRejection(
          Reflect.apply(hook as (error: NormalizedError) => unknown, undefined, [root]),
        )
      } catch {
        // Observability callbacks must never change the result.
      }
      return root
    },
  }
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
export function normalizeError(input: unknown, options?: NormalizeOptions): NormalizedError {
  const { safe, dropped } = safeOptions(options)
  const root = createNormalizer(safe).normalize(input)
  if (!dropped) return root
  const c = new Collector()
  c.add("inspection-failed", "options")
  return Object.freeze(
    markBuilt({
      ...root,
      truncated: Object.freeze([...(ownView(root).truncated ?? []), ...c.records]),
    }),
  )
}

const OPTION_KEYS = [
  "limits",
  "redaction",
  "definitions",
  "parsers",
  "parser",
  "context",
  "groups",
  "includeStack",
  "diagnostics",
  "hooks",
] as const

/**
 * Copies the options through descriptors, so an accessor on the options object never runs, and drops limits
 * that `resolveLimits` rejects. What is dropped falls back to its default, and `dropped` says so.
 */
function safeOptions(options: unknown): { safe: NormalizeOptions; dropped: boolean } {
  const safe = Object.create(null) as Record<string, unknown>
  let dropped = false
  if (!isObjectLike(options)) return { safe, dropped: options !== undefined && options !== null }
  for (const key of OPTION_KEYS) {
    try {
      const d = Reflect.getOwnPropertyDescriptor(options, key)
      if (d === undefined) continue
      if (isData(d)) safe[key] = d.value
      else dropped = true
    } catch {
      dropped = true
    }
  }
  try {
    resolveLimits(safe["limits"] as Partial<ResourceLimits> | undefined)
  } catch {
    delete safe["limits"]
    dropped = true
  }
  return { safe: safe as NormalizeOptions, dropped }
}

function finish(
  definition: ErrorDefinition,
  shown: ShownValues,
  diagnostics: DiagnosticErrorData | undefined,
  causes: readonly NormalizedError[],
  aggregate: readonly NormalizedError[] | undefined,
  c: Collector,
  retry?: RetryMetadata,
  extraGroups: readonly string[] = [],
): NormalizedError {
  return assemble(definition, shown, diagnostics, causes, aggregate, c, retry, extraGroups)
}

function consumerGroups(state: State, definition: ErrorDefinition): readonly string[] | undefined {
  let kept: readonly string[] | undefined
  try {
    const raw = typeof state.groups === "function" ? state.groups(definition) : state.groups
    kept = raw.filter(isGroup)
  } catch {
    // A consumer's groups function cannot change the result.
  }
  return kept
}

function parserContext(state: State, c: Collector): ParserContext {
  return {
    limits: state.pass.limits,
    inspect: (value) =>
      isObjectLike(value) ? readOwnData(value, state.pass, c) : new Map<string, unknown>(),
    readArray: (value, max) =>
      readArray(
        value,
        Math.min(
          max ?? state.pass.limits.maxAggregateErrors,
          state.pass.limits.maxInspectedProperties,
        ),
        state.pass,
        c,
        "parser",
      ),
    arrayLength: (value) => readLength(value),
    findDefinition: (code, version) => state.definitions.find(code, version),
  }
}

/** Only called inside the parser's `try`, so a `null` result throws and counts as a parser failure. */
function validResult(result: unknown): result is ParserResult {
  const r = result as Partial<Record<keyof ParserResult, unknown>>
  if (!isErrorDefinition(ownRead(r, "definition"))) return false
  if (r.retry !== undefined && !isValidRetry(r.retry)) return false
  if (r.fields !== undefined && !Array.isArray(r.fields)) return false
  if (r.causes !== undefined && !Array.isArray(r.causes)) return false
  if (r.aggregate !== undefined && !Array.isArray(r.aggregate)) return false
  if (
    r.truncations !== undefined &&
    !(Array.isArray(r.truncations) && r.truncations.every(isObjectLike))
  )
    return false
  return validDiagnostics(ownView(r.diagnostics))
}

const DIAGNOSTIC_TEXT = ["message", "source", "provider", "originalCode", "fix"] as const

function validDiagnostics(value: unknown): boolean {
  if (value === undefined) return true
  if (typeof value !== "object") return false
  // Reading a `null` block throws, which also counts as a parser failure.
  return DIAGNOSTIC_TEXT.every((key) => {
    const text = (value as Record<string, unknown>)[key]
    return text === undefined || typeof text === "string"
  })
}

function builtinHit(
  definition: ErrorDefinition,
  props: ReadonlyMap<string, unknown>,
): BuiltinMatch {
  return {
    definition,
    parameters: props.get("parameters"),
    fields: props.get("fields"),
    details: props.get("details"),
    metadata: props.get("metadata"),
    fix: props.get("fix"),
    retry: props.get("retry"),
  }
}

function resolveBuiltin(
  props: ReadonlyMap<string, unknown>,
  state: State,
): BuiltinMatch | undefined {
  const identity = props.get("identity")
  if (isValidIdentity(identity)) {
    const found = state.definitions.find(identity.code, identity.version)
    if (found !== undefined) return builtinHit(found, props)
  }
  // A code that is not a string matches no definition and neither cancellation code.
  const code = props.get("code") as string
  const version = props.get("version")
  const found = state.definitions.find(code, typeof version === "number" ? version : undefined)
  if (found !== undefined) return builtinHit(found, props)
  if (code === "ABORT_ERR" || code === "ERR_CANCELED") return { definition: CORE_CANCELLED }
  return undefined
}

/** A genuine DOMException for an abort or a timeout, which carries no data property to read. */
function resolveDomException(target: object | undefined): BuiltinMatch | undefined {
  const kind = domExceptionKind(target)
  if (kind === undefined) return undefined
  return { definition: kind === "cancelled" ? CORE_CANCELLED : CORE_TIMEOUT }
}

interface Subject {
  readonly input: unknown
  readonly props: ReadonlyMap<string, unknown>
  /** The input when it is a non-function object, else undefined. */
  readonly target: object | undefined
  readonly native: boolean
  readonly errorLike: boolean
  /** True when `definition.create` made the input, so its values are the author's. */
  readonly created: boolean
}

interface Source {
  readonly definition: ErrorDefinition
  readonly rawParameters: unknown
  readonly rawFields: unknown
  /** The `details` of an author's error or a parser: server-side metadata. */
  readonly rawDetails: unknown
  readonly rawMetadata: unknown
  /** Metadata a parser says repeats the thrown value's own text. Kept only with "full". */
  readonly rawThrownMetadata: unknown
  readonly rawFix: unknown
  /** Values of a value that is not an author's: kept as metadata with "full", never published. */
  readonly foreign: { readonly parameters: unknown; readonly details: unknown } | undefined
  /** True when a definition's code or a parser wrote the text, so it holds no thrown text. */
  readonly authored: boolean
  readonly retry: RetryMetadata | undefined
  readonly parserDiagnostics: ParserResult["diagnostics"]
  /** True when a parser produced the source, so its strings were read from the thrown value. */
  readonly parsed: boolean
}

interface DiagnosticsDraft {
  message?: string
  stack?: string
  source?: string
  provider?: string
  originalCode?: string
  thrownType?: string
  fix?: string
  docs?: string
  origin?: ErrorOrigin
  metadata?: Readonly<Record<string, JsonValue>>
}

function inspectSubject(input: unknown, pass: Pass, c: Collector): Subject {
  const isObject = isObjectLike(input) && typeof input !== "function"
  const props = isObject ? readOwnData(input, pass, c) : new Map<string, unknown>()
  const native = isObject && isNativeError(input)
  const errorLike =
    native || typeof props.get("message") === "string" || typeof props.get("stack") === "string"
  return {
    input,
    props,
    target: isObject ? input : undefined,
    native,
    errorLike,
    created: isObject && isCreatedError(input),
  }
}

/** Runs parsers in deterministic order, each isolated so one failure cannot affect the next. */
function runParsers(subject: Subject, state: State, c: Collector): ParserResult | undefined {
  const { pass } = state
  const context = parserContext(state, c)
  for (const parser of state.candidates) {
    if (pass.parserRuns <= 0) {
      c.add("parser-limit")
      return undefined
    }
    pass.parserRuns--
    try {
      if (!parser.match(subject.input, context)) continue
      const parsed = parser.parse(subject.input, context)
      ignoreRejection(parsed)
      if (parsed === undefined) continue
      // Invalid output counts as a failure of the parser.
      const seen = ownView(parsed)
      if (!validResult(seen)) throw new TypeError()
      return seen
    } catch {
      c.add("parser-failed", parser.id)
      try {
        const hook = (ownView(state.hooks).onParserFailure ?? unobserved) as (
          info: unknown,
        ) => unknown
        ignoreRejection(Reflect.apply(hook, state.hooks, [{ parserId: parser.id }]))
      } catch {
        // Hooks cannot change the result.
      }
    }
  }
  return undefined
}

/** Takes a parser result as is, or recognizes built-in evidence, or falls back to the unknown definition. */
function resolveSource(
  result: ParserResult | undefined,
  subject: Subject,
  state: State,
  c: Collector,
): Source {
  if (result !== undefined) {
    // A record of a kind the schema does not know would make the error unserializable, so it is dropped.
    result.truncations?.forEach((each) => {
      const t = ownView(each)
      if (TRUNCATION_KINDS.has(t.kind)) c.add(t.kind, t.where, t.omitted)
    })
    return {
      definition: result.definition,
      rawParameters: result.parameters,
      rawFields: result.fields,
      rawDetails: result.details,
      rawMetadata: ownView(result.diagnostics)?.metadata,
      rawThrownMetadata: ownView(result.diagnostics)?.thrownMetadata,
      rawFix: undefined,
      foreign: undefined,
      authored: true,
      retry: result.retry,
      parserDiagnostics: ownView(result.diagnostics),
      parsed: true,
    }
  }
  // A value that is not an object has no properties, so nothing is recognized in it.
  const builtin = ownView(
    resolveBuiltin(subject.props, state) ?? resolveDomException(subject.target),
  )
  // Only a value `definition.create` made, or a parser, is the author's: it alone may publish parameters and fields.
  const own = subject.created
  return {
    definition: builtin?.definition ?? CORE_UNKNOWN,
    rawParameters: own ? builtin?.parameters : undefined,
    rawFields: own ? builtin?.fields : undefined,
    rawDetails: own ? builtin?.details : undefined,
    rawMetadata: builtin?.metadata,
    rawThrownMetadata: undefined,
    rawFix: builtin?.fix,
    foreign:
      builtin !== undefined && !own
        ? { parameters: builtin.parameters, details: builtin.details }
        : undefined,
    authored: own,
    retry: own && isValidRetry(builtin?.retry) ? (builtin?.retry as RetryMetadata) : undefined,
    parserDiagnostics: undefined,
    parsed: false,
  }
}

const THROWN_TYPE = /^[A-Za-z][A-Za-z0-9_.]{0,63}$/
const ORIGINAL_CODE = /^[A-Za-z0-9_.:-]{1,64}$/

/** The class name or `typeof` of the thrown value, in the grammar of `diagnostics.thrownType`. */
function thrownTypeOf(subject: Subject, policy: RedactionPolicy): string {
  if (subject.errorLike) {
    // Only an object can look like an error.
    const name = readInheritedString(subject.input as object, "name")
    if (name !== undefined && THROWN_TYPE.test(name) && !containsSecret(name, policy)) return name
    return "Error"
  }
  return typeName(subject.input)
}

// A name, a code or a dotted path: the only strings a parser keeps outside "full".
const PLAIN_NAME = /^[A-Za-z0-9_]{1,64}(?:\.[A-Za-z0-9_]{1,64}){0,15}$/

/**
 * What a parser read from the thrown value, as it may be logged by default: a string that is an identifier or a
 * dotted path stays and any other becomes "?", in values and in key names. Numbers and booleans stay.
 */
function namesOnly(value: JsonValue, policy: RedactionPolicy, depth = 0): JsonValue {
  if (typeof value === "string")
    return PLAIN_NAME.test(value) && !containsSecret(value, policy) ? value : "?"
  if (typeof value === "number" || typeof value === "boolean") return value
  if (value === null || depth > 4) return null
  if (Array.isArray(value)) return value.map((item) => namesOnly(item, policy, depth + 1))
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      PLAIN_NAME.test(key) ? key : "?",
      namesOnly(item, policy, depth + 1),
    ]),
  )
}

/** Fills a template from the redacted metadata, then the redacted parameters. */
function developerText(
  template: string,
  metadata: Readonly<Record<string, JsonValue>> | undefined,
  parameters: Readonly<Record<string, JsonValue>> | undefined,
): string {
  return fillPlaceholders(template, metadata, parameters)
}

function diagnosticMetadata(
  subject: Subject,
  source: Source,
  state: State,
  c: Collector,
): Record<string, JsonValue> {
  const { pass } = state
  const full = state.diagnostics === "full"
  const { definition } = source
  const metadata: Record<string, JsonValue> = Object.create(null)
  const keep = (key: string, value: JsonValue): void => {
    if (ownView(definition).diagnosticMetadataKeys?.includes(key) === false) return
    define(metadata, key, {
      value,
      enumerable: true,
      configurable: true,
    })
  }
  const add = (raw: unknown): void => {
    const record = toJsonRecord(raw, pass, c, "diagnostics.metadata", "diagnostics.metadata")
    for (const [key, value] of Object.entries(record ?? {}))
      if (full || !source.parsed) keep(key, value)
      else keep(PLAIN_NAME.test(key) ? key : "?", namesOnly(value, pass.policy))
  }
  // Metadata of an author's own error is authored; that of any other value is its text, so only "full" keeps it.
  if (full || source.authored) {
    add(source.rawDetails)
    add(source.rawMetadata)
  }
  if (full) add(source.rawThrownMetadata)
  if (!full) return metadata
  // Public values of a value that is not an author's stay on the server, where its owner can still read them.
  for (const name of ["parameters", "details"] as const) {
    const raw = source.foreign?.[name]
    const record = toJsonRecord(raw, pass, c, "diagnostics.metadata", "diagnostics.metadata")
    if (record !== undefined && !(name in metadata)) keep(name, record)
  }
  // Only an object can look like an error. Its name may sit on a prototype.
  const name = subject.errorLike ? readInheritedString(subject.input as object, "name") : undefined
  if (name !== undefined && !("errorName" in metadata)) {
    define(metadata, "errorName", {
      value: cleanString(name, pass, c, "diagnostics.metadata"),
      enumerable: true,
    })
  }
  if (!subject.errorLike && !("thrownType" in metadata))
    define(metadata, "thrownType", {
      value: typeName(subject.input),
      enumerable: true,
    })
  return metadata
}

function diagnosticMessage(subject: Subject, source: Source): string | undefined {
  const { input, props } = subject
  const isObject = subject.target !== undefined
  const own = props.get("message")
  const message = typeof own === "string" ? own : undefined
  const primitiveText =
    !isObject && input !== null && input !== undefined ? textOf(input) : undefined
  return source.parserDiagnostics?.message ?? message ?? primitiveText
}

function diagnosticOriginalCode(
  subject: Subject,
  source: Source,
  full: boolean,
): string | undefined {
  const code = subject.props.get("code")
  const found =
    source.parserDiagnostics?.originalCode ??
    (typeof code === "string" || typeof code === "number" ? String(code) : undefined)
  // Outside "full" a code is kept only when it has the shape of one, so a driver cannot smuggle text into it.
  // A missing code reads as the word "undefined", which has the shape of one and is returned as it is: missing.
  return full || ORIGINAL_CODE.test(String(found)) ? found : undefined
}

/** The stack of the subject: its own data property, else the one a native error builds. */
function stackOf(subject: Subject): unknown {
  return (
    subject.props.get("stack") ??
    (subject.native ? readNativeStack(subject.input as object) : undefined)
  )
}

function addStackFields(
  subject: Subject,
  state: State,
  c: Collector,
  built: DiagnosticsDraft,
): void {
  const stack = stackOf(subject)
  if (typeof stack !== "string") return
  const full = state.diagnostics === "full"
  const own = subject.props.get("message")
  // A message on the prototype, as `new Error()` has, still marks where the header ends.
  // A string stack was read from an object, so the input is one.
  const message =
    typeof own === "string" ? own : readInheritedString(subject.input as object, "message")
  const kept = full ? stack : keepFrames(stack, message)
  if (kept === undefined) return
  if (state.includeStack) built.stack = cleanString(kept, state.pass, c, "diagnostics.stack")
  const frames = full ? framesOf(stack, message) : kept
  const origin = parseOrigin(frames.slice(0, 20_000), state.pass.policy)
  if (origin !== undefined) built.origin = origin
}

/** The stack after its message, so text in the message cannot pose as a frame. */
function framesOf(stack: string, message: unknown): string {
  // Searching for anything but a string would run its `toString`.
  if (typeof message !== "string") return stack
  // An empty or missing message cuts nothing that could hold a frame, so neither needs its own check.
  const at = stack.indexOf(message)
  // Only the header holds the message: after "Name: " and up to a line end. Elsewhere it is chance, such as a
  // Firefox stack, which has no header, whose function name matches.
  const before = stack.slice(0, at)
  const after = stack.charAt(at + message.length)
  const header =
    (at === 0 || before.endsWith(": ")) &&
    !before.includes("\n") &&
    (after === "" || after === "\n")
  return header ? stack.slice(at + message.length) : stack
}

function addSourceFields(
  source: Source,
  state: State,
  c: Collector,
  built: DiagnosticsDraft,
  texts: {
    readonly metadata: Readonly<Record<string, JsonValue>> | undefined
    readonly parameters: Readonly<Record<string, JsonValue>> | undefined
  },
): void {
  const { pass } = state
  const parsed = source.parserDiagnostics
  const full = state.diagnostics === "full"
  const shown = (text: string): string => (full ? text : String(namesOnly(text, pass.policy)))
  if (parsed?.source !== undefined)
    built.source = cleanString(shown(parsed.source), pass, c, "diagnostics.source")
  if (parsed?.provider !== undefined)
    built.provider = cleanString(shown(parsed.provider), pass, c, "diagnostics.provider")
  // A fix on a value that is not an author's is its text.
  const callFix =
    typeof source.rawFix === "string" && (full || source.authored) ? source.rawFix : undefined
  // A parser's own fix may hold thrown text, so only "full" keeps it.
  const rawFix =
    (full ? parsed?.fix : undefined) ?? callFix ?? ownView(source.definition).developerFix
  if (rawFix !== undefined)
    built.fix = cleanString(
      developerText(rawFix, texts.metadata, texts.parameters),
      pass,
      c,
      "diagnostics.fix",
      // A definition's or a call's text is the developer's; a parser's fix may hold thrown text.
      !full || parsed?.fix === undefined,
    )
  const { docs } = ownView(source.definition)
  if (docs !== undefined) built.docs = cleanString(docs, pass, c, "diagnostics.docs")
}

/** Builds the diagnostics block. It is always redacted and never part of the public data. */
function buildDiagnostics(
  subject: Subject,
  source: Source,
  state: State,
  c: Collector,
  picked: PublicErrorData["parameters"],
): DiagnosticErrorData | undefined {
  const { pass } = state
  // Developer templates read the values redacted: diagnostics is a log, not the client.
  const { developerMessage, developerFix } = ownView(source.definition)
  const templated =
    developerMessage !== undefined ||
    developerFix !== undefined ||
    typeof source.rawFix === "string" ||
    source.parserDiagnostics?.fix !== undefined
  const full = state.diagnostics === "full"
  const read = templated
    ? toJsonRecord(
        source.rawParameters,
        pass,
        c,
        "diagnostics.parameters",
        "diagnostics.parameters",
      )
    : undefined
  // Outside "full", a developer template gets only the parser's declared values that are not text.
  const parameters = full || !source.parsed ? read : picked
  const metadata = diagnosticMetadata(subject, source, state, c)
  const found = diagnosticOriginalCode(subject, source, full)
  const originalCode =
    found === undefined || full || !source.parsed ? found : String(namesOnly(found, pass.policy))
  const built: DiagnosticsDraft = {}
  const template = ownView(source.definition).developerMessage
  const redactedMetadata = Object.keys(metadata).length > 0 ? metadata : undefined
  if (full) {
    const messageText = diagnosticMessage(subject, source)
    if (messageText !== undefined)
      built.message = cleanString(messageText, pass, c, "diagnostics.message")
  }
  addStackFields(subject, state, c, built)
  if (template !== undefined && (!full || ownRead(built, "message") === undefined))
    built.message = cleanString(
      developerText(template, redactedMetadata, parameters),
      pass,
      c,
      "diagnostics.message",
      true,
    )
  built.thrownType = thrownTypeOf(subject, state.pass.policy)
  addSourceFields(source, state, c, built, { metadata: redactedMetadata, parameters })
  if (originalCode !== undefined)
    built.originalCode = cleanString(originalCode, pass, c, "diagnostics.originalCode")
  if (redactedMetadata !== undefined) built.metadata = Object.freeze(metadata)
  return Object.freeze(built)
}

/** Collects the raw cause and aggregate children, capped by the aggregate limit. */
function rawRelations(
  result: ParserResult | undefined,
  subject: Subject,
  pass: Pass,
  c: Collector,
): { readonly causes: unknown[]; readonly aggregate: unknown[] | undefined } {
  const causes = Array.of<unknown>()
  let aggregate: unknown[] | undefined
  const { props, errorLike } = subject
  // A parser may pass on arrays from the input, so they are read like any other: bounded, no getters.
  const list = (value: unknown, where: "causes" | "aggregate"): readonly unknown[] | undefined =>
    readArray(value, pass.limits.maxAggregateErrors, pass, c, where, "aggregate-count")
  if (result?.causes !== undefined) causes.push(...(list(result.causes, "causes") ?? []))
  else if (errorLike && props.get("cause") !== undefined) causes.push(props.get("cause"))
  const children = result?.aggregate ?? (errorLike ? props.get("errors") : undefined)
  const read = list(children, "aggregate")
  if (read !== undefined) aggregate = [...read]
  return { causes, aggregate }
}

function normalizeNode(
  input: unknown,
  state: State,
  depth: number,
  ancestors: Set<object | undefined>,
): NormalizedError {
  // An error this library built is already redacted and bounded.
  if (isBuiltError(input)) return input
  const { pass } = state
  const c = new Collector()
  pass.nodes--
  const subject = inspectSubject(input, pass, c)
  const result = runParsers(subject, state, c)
  const source = resolveSource(result, subject, state, c)
  const { definition } = source
  // A parser read its values from the thrown value: outside "full" their text is another system's, not the author's.
  const untrusted = source.parsed && state.diagnostics !== "full"
  const parameters = pickParameters(source.rawParameters, definition, pass, c, untrusted)
  const fields = definition.audience === "user" ? pickFields(source.rawFields, pass, c) : undefined
  const diagnostics =
    state.diagnostics !== "off"
      ? buildDiagnostics(subject, source, state, c, parameters)
      : undefined
  const relations = rawRelations(result, subject, pass, c)
  // `undefined` for a value that is not an object; no child lookup asks for it.
  const { target } = subject
  ancestors.add(target)
  try {
    const causes = normalizeChildren(relations.causes, "causes", state, depth, ancestors, c)
    const aggregate =
      relations.aggregate === undefined
        ? undefined
        : normalizeChildren(relations.aggregate, "aggregate", state, depth, ancestors, c)
    return finish(
      definition,
      { parameters, fields },
      diagnostics,
      causes,
      aggregate,
      c,
      source.retry,
      consumerGroups(state, definition),
    )
  } finally {
    ancestors.delete(target)
  }
}

function normalizeChildren(
  children: readonly unknown[],
  where: "causes" | "aggregate",
  state: State,
  depth: number,
  ancestors: Set<object | undefined>,
  c: Collector,
): NormalizedError[] {
  const out: NormalizedError[] = []
  if (children.length === 0) return out
  if (depth >= state.pass.limits.maxCauseDepth) {
    c.add("cause-depth", where, children.length)
    return out
  }
  let skipped = 0
  for (const child of children) {
    if (isObjectLike(child) && ancestors.has(child)) {
      c.add("circular", where)
      continue
    }
    if (state.pass.nodes <= 0) {
      skipped++
      continue
    }
    out.push(normalizeNode(child, state, depth + 1, ancestors))
  }
  if (skipped > 0) c.add("error-count", where, skipped)
  return out
}

/** Text of a thrown primitive. A function has none: asking it would run its own code. */
function textOf(value: unknown): string | undefined {
  return typeof value === "function" ? undefined : String(value)
}
