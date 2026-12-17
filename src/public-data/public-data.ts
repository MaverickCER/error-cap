import { described, define, ownView } from "../built/index.js"
import { fillPlaceholders, removeControl } from "../fill/index.js"
import type { ErrorDefinition } from "../definitions/index.js"
import { containsSecret } from "../redaction/index.js"
import { Collector, readArray, readOwnData, type Pass } from "../safe/index.js"
import {
  PROBLEM_CODES,
  type ParameterSpec,
  type ParameterValue,
  type ProblemCode,
  type PublicErrorData,
  type PublicFieldProblem,
  type RetryMetadata,
} from "../types/index.js"

// The one place that decides what a client may see. Nothing here reads a value's shape for secrets: a value is
// published only when a definition declares it and it fits the declaration.

const DEFAULT_TEXT_LENGTH = 200
/** A number without declared bounds is published only below this size. */
const NUMBER_BOUND = 1e12
const ISO_DATE =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d))?$/
const MAX_FIELDS = 50
const MAX_PATH = 10
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const MAX_INDEX = 9999
const MAX_CORRELATION_ID = 128
const MAX_RETRY_MS = 31_536_000_000

/** `text` cut to `max` characters, never between the two halves of a surrogate pair. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text
  const last = text.charCodeAt(max - 1)
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max)
}

function isDate(value: unknown): boolean {
  const match = typeof value === "string" ? ISO_DATE.exec(value) : null
  if (match === null) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  // The calendar rolls an impossible day over into another month, and a day has at most two digits, so it
  // never rolls all the way round to the same one.
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  return date.getUTCMonth() === month - 1
}

function isWithin(value: number, min: number | undefined, max: number | undefined): boolean {
  const aboveMin = min === undefined ? value > -NUMBER_BOUND : value >= min
  return aboveMin && (max === undefined ? value < NUMBER_BOUND : value <= max)
}

function fit(
  spec: ParameterSpec,
  value: unknown,
  pass: Pass,
  c: Collector,
): ParameterValue | undefined {
  switch (spec.type) {
    case "boolean":
      return typeof value === "boolean" ? value : undefined
    case "integer":
    case "number": {
      const finite = spec.type === "integer" ? Number.isSafeInteger(value) : Number.isFinite(value)
      return finite && isWithin(value as number, spec.min, spec.max) ? (value as number) : undefined
    }
    case "date":
      return isDate(value) ? (value as string) : undefined
    case "enum":
      return spec.values.includes(value as string) ? (value as string) : undefined
    case "text": {
      if (typeof value !== "string") return undefined
      const max = Math.min(spec.maxLength ?? DEFAULT_TEXT_LENGTH, pass.limits.maxStringLength)
      // Cut first, so the work is bounded by the declaration and not by the input.
      const text = removeControl(cut(value, max * 2))
      if (text.length <= max && value.length <= max * 2) return text
      c.add("string-length", "public.parameters")
      return cut(text, max)
    }
  }
}

/**
 * The values of `raw` that the definition declares and that fit their declarations, read without running a getter.
 * With `untrusted`, for values read back from a remote or stored payload, text parameters are left out too: another
 * system chose that text, and it must not reach a log. Undefined when there are none.
 */
export function pickParameters(
  raw: unknown,
  definition: ErrorDefinition,
  pass: Pass,
  c: Collector,
  untrusted = false,
): PublicErrorData["parameters"] {
  if (definition.audience !== "user" || typeof raw !== "object" || raw === null) return undefined
  const given = readOwnData(raw, pass, c)
  const picked = Object.create(null) as Record<string, ParameterValue>
  for (const [name, spec] of Object.entries(definition.parameters)) {
    if (untrusted && spec.type === "text") continue
    const value = fit(ownView(spec), given.get(name), pass, c)
    if (value !== undefined) picked[name] = value
  }
  return Object.keys(picked).length > 0 ? Object.freeze(picked) : undefined
}

function segmentOf(segment: unknown): string | number {
  if (typeof segment === "number")
    return Number.isInteger(segment) && segment >= 0 && segment <= MAX_INDEX ? segment : "?"
  // A key shaped like a known secret is hidden too; this only hides more.
  return typeof segment === "string" && IDENTIFIER.test(segment) && !containsSecret(segment)
    ? segment
    : "?"
}

/** True for a code of {@link PROBLEM_CODES}. */
export function isProblemCode(value: unknown): value is ProblemCode {
  return (PROBLEM_CODES as readonly unknown[]).includes(value)
}

/**
 * The publishable form of a list of field problems: at most 50, identifier segments kept and any other shown as `?`,
 * and a listed code. Undefined when there are none.
 */
export function pickFields(
  raw: unknown,
  pass: Pass,
  c: Collector,
): readonly PublicFieldProblem[] | undefined {
  const items = readArray(raw, MAX_FIELDS, pass, c, "public.fields", "validation-issues")
  const fields: PublicFieldProblem[] = []
  if (items === undefined) return undefined
  for (const item of items) {
    if (typeof item !== "object" || item === null) continue
    const props = readOwnData(item, pass, c)
    const path = readArray(props.get("path"), MAX_PATH, pass, c, "public.fields")
    if (path === undefined) continue
    const code = props.get("code")
    fields.push(
      Object.freeze({
        path: Object.freeze(path.map(segmentOf)),
        code: isProblemCode(code) ? code : "invalid",
      }),
    )
  }
  return fields.length > 0 ? Object.freeze(fields) : undefined
}

/** The retry advice a client receives: the flag and a bounded delay. The reason stays on the server. */
export function clientRetry({ retryable, retryAfterMs }: RetryMetadata): RetryMetadata {
  return Object.freeze({
    retryable,
    // An absent delay is not zero or more.
    ...((retryAfterMs as number) >= 0
      ? { retryAfterMs: Math.min(Math.ceil(retryAfterMs as number), MAX_RETRY_MS) }
      : {}),
  })
}

/** The correlation id a client receives: control characters removed and at most 128 characters. */
export function clientCorrelationId(id: string | undefined): string | undefined {
  if (id === undefined) return undefined
  const text = cut(removeControl(id), MAX_CORRELATION_ID)
  return text === "" ? undefined : text
}

/** A registry symbol, so another copy of the package (the CommonJS build) reads it too. */
const PUBLIC = Symbol.for("error-cap.public")

/** Marks a public block as made by this library, then freezes it. */
export function markPublic(data: PublicErrorData): PublicErrorData {
  define(data, PUBLIC, { value: true, enumerable: false })
  return Object.freeze(data)
}

/** True for a public block this library made, which therefore follows the rules above. */
export function isLibraryPublic(data: unknown): data is PublicErrorData {
  try {
    if (typeof data !== "object" || !data) return false
    return described(Reflect.getOwnPropertyDescriptor(data, PUBLIC), "value") === true
  } catch {
    return false
  }
}

/** What one occurrence may add to the public block. */
export interface ShownValues {
  /** From `pickParameters`. */
  readonly parameters?: PublicErrorData["parameters"] | undefined
  /** From `pickFields`. */
  readonly fields?: PublicErrorData["fields"] | undefined
}

/**
 * Builds the public block from a definition, so the message never comes from the input. `parameters` come from
 * `pickParameters` and `fields` from `pickFields`; only they fill the placeholders.
 */
export function definitionPublicData(
  definition: ErrorDefinition,
  extra?: ShownValues,
): PublicErrorData {
  definition = ownView(definition)
  extra = ownView(extra)
  const fields = definition.audience === "user" ? extra?.fields : undefined
  return markPublic({
    message: fillPlaceholders(definition.publicMessage, extra?.parameters),
    messageId: definition.messageId,
    ...(definition.troubleshooting !== undefined
      ? {
          troubleshooting: Object.freeze({
            id: definition.troubleshooting.id,
            action: definition.troubleshooting.action,
          }),
        }
      : {}),
    ...(extra?.parameters !== undefined ? { parameters: extra.parameters } : {}),
    ...(fields !== undefined ? { fields } : {}),
  })
}
