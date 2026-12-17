import { described, isData, define } from "../built/index.js"
import {
  applySpans,
  findSecrets,
  MAX_SCAN_LENGTH,
  shouldRedactValue,
  type RedactionPolicy,
} from "../redaction/index.js"
import type { JsonValue, ResourceLimits, TruncationKind, TruncationRecord } from "../types/index.js"

const MAX_RECORDS = 20

/** Collects truncation records for one normalized node, deduplicated and bounded. */
export class Collector {
  // Declared without an initializer and set in the constructor, so the build keeps no class-field helper.
  declare private readonly seen: Set<string>
  declare readonly records: TruncationRecord[]
  constructor() {
    this.seen = new Set<string>()
    this.records = []
  }
  add(kind: TruncationKind, where?: string, omitted?: number): void {
    const id = `${kind}|${where ?? ""}`
    if (this.seen.has(id) || this.records.length >= MAX_RECORDS) return
    this.seen.add(id)
    const record: { kind: TruncationKind; where?: string; omitted?: number } = { kind }
    // Records from a custom parser arrive here too, so only values the schema allows are kept.
    if (typeof where === "string") record.where = where
    // Only a number passes `Number.isSafeInteger`, so this also leaves out an absent count.
    if (Number.isSafeInteger(omitted) && (omitted as number) > 0) record.omitted = omitted as number
    this.records.push(Object.freeze(record))
  }
}

/** State shared by one whole normalization pass. */
export interface Pass {
  readonly limits: ResourceLimits
  readonly policy: RedactionPolicy
  props: number
  nodes: number
  parserRuns: number
  /**
   * Characters that may still be searched for secrets, in diagnostics and in everything else. They are counted
   * apart, so large diagnostics cannot use up what public fields and ids need.
   */
  readonly scan: { diagnostics: number; other: number }
}

export function newPass(limits: ResourceLimits, policy: RedactionPolicy): Pass {
  return {
    limits,
    policy,
    props: limits.maxInspectedProperties,
    nodes: limits.maxErrorNodes,
    parserRuns: limits.maxParserExecutions,
    scan: { diagnostics: SCAN_BUDGET, other: SCAN_BUDGET },
  }
}

export function isObjectLike(value: unknown): value is object {
  return (typeof value === "object" && value !== null) || typeof value === "function"
}

function isDangerousKey(key: string): boolean {
  return key === "__proto__" || key === "constructor" || key === "prototype"
}

/** Own enumerable-or-not data properties, read through descriptors so getters never run. */
export function readOwnData(target: object, pass: Pass, c: Collector): Map<string, unknown> {
  const out = new Map<string, unknown>()
  // What may still be inspected.
  const room = Math.max(pass.props, 0)
  // Not a number for a value without a length, which is never over the limit.
  const length = Number(readLength(target))
  // An array longer than what may still be inspected is cut before its keys are listed.
  if (length > room) {
    c.add("property-limit", undefined, length)
    return out
  }
  let keys: (string | symbol)[]
  try {
    keys = Reflect.ownKeys(target)
  } catch {
    c.add("inspection-failed")
    return out
  }
  const names = keys.filter((key): key is string => typeof key === "string")
  // The list is cut before it is read, so the work is bounded by the list itself.
  const taken = names.slice(0, room)
  pass.props -= taken.length
  for (const key of taken) {
    try {
      const descriptor = Reflect.getOwnPropertyDescriptor(target, key)
      if (isData(descriptor)) out.set(key, descriptor.value)
    } catch {
      c.add("inspection-failed")
    }
  }
  if (names.length > room) c.add("property-limit", undefined, keys.length - taken.length)
  return out
}

/** The `length` of an array, which every array owns. A proxy can report a non-number, which reads as undefined. */
function ownLength(array: readonly unknown[]): number | undefined {
  const d = Reflect.getOwnPropertyDescriptor(array, "length") as PropertyDescriptor
  const length: unknown = d.value
  return typeof length === "number" ? length : undefined
}

/** The length getter of `%TypedArray%.prototype`, a built-in that checks its receiver. Every ES2015 runtime has it. */
const typedArrayLength = (
  Reflect.getOwnPropertyDescriptor(
    Reflect.getPrototypeOf(Uint8Array.prototype) as object,
    "length",
  ) as PropertyDescriptor
).get as () => number

/**
 * Own array length through the descriptor, or the element count of a typed array through the platform's own getter;
 * no user code runs. A typed array lists every index as a key, so its length decides before any key is listed.
 */
export function readLength(value: unknown): number | undefined {
  try {
    if (Array.isArray(value)) return ownLength(value)
    if (ArrayBuffer.isView(value)) return typedArrayLength.call(value)
  } catch {
    // A revoked or hostile proxy has no readable length, and a DataView has no element count.
  }
  return undefined
}

/** Reads array-like elements through descriptors, up to `max`. Returns undefined when the value is not an array. */
export function readArray(
  value: unknown,
  max: number,
  pass: Pass,
  c: Collector,
  where?: string,
  overflow?: TruncationKind,
): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(value)) return undefined
    const length = ownLength(value) ?? 0
    const take = Math.min(length, max)
    const items: unknown[] = []
    for (let i = 0; i < take; i++) {
      if (pass.props <= 0) {
        c.add("property-limit", where, length - i)
        return items
      }
      pass.props--
      const descriptor = Reflect.getOwnPropertyDescriptor(value, String(i))
      items.push(described(descriptor, "value"))
    }
    if (length > take && overflow !== undefined) c.add(overflow, where, length - take)
    return items
  } catch {
    c.add("inspection-failed", where)
    return undefined
  }
}

// These bound the work only. Length never decides whether something is a secret.
/** Characters searched across one whole error, half of them for diagnostics: 262,144 in all. */
const SCAN_BUDGET = 131_072
/** The end of a partly searched string is never shown: a secret there may be only half present. */
const CUT_MARGIN = 1_024

/**
 * Redacts, then shortens, recording the loss. A string too long to search whole is recorded as
 * `incomplete-scan`; a public one is then replaced, and a diagnostic one shows only searched text.
 */
export function cleanString(
  value: string,
  pass: Pass,
  c: Collector,
  where: string,
  authored = false,
): string {
  const budget = where.startsWith("diagnostics") ? "diagnostics" : "other"
  const max = pass.limits.maxStringLength
  const replacement = pass.policy.replacement
  const window = Math.min(MAX_SCAN_LENGTH, pass.scan[budget])
  const complete = value.length <= window
  if (!complete) {
    c.add("incomplete-scan", where)
    if (where.startsWith("public.")) return replacement
  }
  const searched = complete ? value : value.slice(0, window)
  pass.scan[budget] -= searched.length
  const end = complete ? searched.length : Math.max(0, window - CUT_MARGIN)
  if (!complete && end === 0) return replacement
  const failed = (): void => c.add("redaction-failed", where)
  const spans = findSecrets(searched, pass.policy, failed, authored)
  let text = applySpans(searched, spans, replacement, 0, end)
  if (text.length > max) {
    text = text.slice(0, max)
    const last = text.charCodeAt(text.length - 1)
    if (last >= 0xd800 && last <= 0xdbff) text = text.slice(0, -1)
    c.add("string-length", where)
  } else if (!complete) c.add("string-length", where)
  return text
}

/**
 * Converts an arbitrary value into bounded, redacted JSON. Functions and undefined are dropped. Dangerous keys are
 * dropped and recorded. Accessors are never invoked.
 */
function toJson(
  value: unknown,
  pass: Pass,
  c: Collector,
  where: string,
  path: readonly string[],
  ancestors: readonly object[],
): JsonValue | undefined {
  switch (typeof value) {
    case "string":
      return cleanString(value, pass, c, where)
    case "number":
      // One of the app's own secrets may be a number.
      if (pass.policy.findValues(String(value)).length > 0) return pass.policy.replacement
      return Number.isFinite(value) ? value : String(value)
    case "boolean":
      return value
    case "bigint":
    case "symbol":
      return cleanString(value.toString(), pass, c, where)
    case "function":
      return undefined
  }
  if (value === null) return null
  if (!isObjectLike(value)) return undefined
  if (ancestors.includes(value)) {
    c.add("circular", where)
    return "[Circular]"
  }
  if (ancestors.length >= pass.limits.maxTraversalDepth) {
    c.add("traversal-depth", where)
    return "[MaxDepth]"
  }
  // A new list for each level, so it grows with the depth even when one object repeats.
  const inside = [...ancestors, value]
  const items = readArray(value, pass.limits.maxMetadataEntries, pass, c, where)
  if (items === undefined)
    return buildRecord(readOwnData(value, pass, c), pass, c, where, path, inside)
  const out = items.map((item, index) => {
    const child = [...path, String(index)]
    const converted = shouldRedactValue(pass.policy, child, item, () =>
      c.add("redaction-failed", where),
    )
      ? pass.policy.replacement
      : toJson(item, pass, c, where, child, inside)
    return converted ?? null
  })
  return Object.freeze(out)
}

/** `key`, numbered when two different keys redact to the same text. */
function freeKey(out: Record<string, JsonValue>, key: string): string {
  let next = key
  // Built without a template, so no edit of the text can make the same name twice.
  for (let i = 2; next in out; i++) next = key.concat(" ", String(i))
  return next
}

function buildRecord(
  props: ReadonlyMap<string, unknown>,
  pass: Pass,
  c: Collector,
  where: string,
  path: readonly string[],
  ancestors: readonly object[],
): Readonly<Record<string, JsonValue>> {
  const out: Record<string, JsonValue> = Object.create(null)
  let entries = 0
  let omitted = 0
  for (const [key, raw] of props) {
    if (isDangerousKey(key)) {
      c.add("unsafe-key", where)
      continue
    }
    if (entries >= pass.limits.maxMetadataEntries) {
      omitted++
      continue
    }
    const child = [...path, key]
    const converted = shouldRedactValue(pass.policy, child, raw, () =>
      c.add("redaction-failed", where),
    )
      ? pass.policy.replacement
      : toJson(raw, pass, c, where, child, ancestors)
    if (converted === undefined) continue
    // Not writable and not configurable, which are the defaults.
    define(out, freeKey(out, cleanString(key, pass, c, where)), {
      value: converted,
      enumerable: true,
    })
    entries++
  }
  if (omitted > 0) c.add("metadata-entries", where, omitted)
  return Object.freeze(out)
}

/** Converts to a bounded JSON dictionary, or undefined when the value is not a plain record. */
export function toJsonRecord(
  value: unknown,
  pass: Pass,
  c: Collector,
  where: string,
  root: string,
): Readonly<Record<string, JsonValue>> | undefined {
  if (typeof value !== "object" || value === null) return undefined
  // An object becomes a record or, when it is an array, a list.
  const converted = toJson(value, pass, c, where, root.split("."), [])
  return Array.isArray(converted) ? undefined : (converted as Readonly<Record<string, JsonValue>>)
}

/**
 * The stack of a branded native error. V8 keeps `stack` as an own accessor, so it is read only when the getter is a
 * built-in function (its source is `[native code]`); user-defined getters are never called. A bound user function also
 * prints as native; that needs code that can already redefine properties on the error.
 */
export function readNativeStack(target: object): string | undefined {
  try {
    const d = Reflect.getOwnPropertyDescriptor(target, "stack")
    const getter = described(d, "get") as (() => unknown) | undefined
    let value = described(d, "value")
    // The runtime builds the stack text on first read and converts `name` and `message` to text to do it, so a stack
    // is read only when both resolve to plain strings (or to nothing) as data properties.
    if (
      getter !== undefined &&
      Function.prototype.toString.call(getter).includes("[native code]") &&
      isPlainText(target, "name") &&
      isPlainText(target, "message")
    )
      value = Reflect.apply(getter, target, [])
    return typeof value === "string" ? value : undefined
  } catch {
    // Inspecting or reading the stack threw.
  }
  return undefined
}

/**
 * True when `key` first resolves, on the object or up its prototype chain, to a data property holding a string or
 * undefined, or to nothing. An accessor or an object value could run code when it is turned into text. A chain
 * longer than 6 levels is not trusted.
 */
function isPlainText(target: object, key: string): boolean {
  let current: object | null = target
  for (let i = 0; i < 6; i++) {
    if (current === null) return true
    const d = Reflect.getOwnPropertyDescriptor(current, key)
    if (d !== undefined) return isData(d) && (typeof d.value === "string" || d.value === undefined)
    current = Reflect.getPrototypeOf(current)
  }
  return false
}

/** A string data property found on the object or up its prototype chain, below the root (at most 6 levels), read through descriptors so no getter runs. */
export function readInheritedString(target: object, key: string): string | undefined {
  let current = target
  try {
    for (let i = 0; i < 6; i++) {
      // A value inherited from the root prototype was put there by someone else; `ownRead` ignores it too.
      if (current !== target && Reflect.getPrototypeOf(current) === null) break
      const d = Reflect.getOwnPropertyDescriptor(current, key)
      if (d !== undefined) return isData(d) && typeof d.value === "string" ? d.value : undefined
      // Past the end of the chain this is null, and the next lookup throws.
      current = Reflect.getPrototypeOf(current) as object
    }
  } catch {
    // The chain ended, or inspecting it threw.
  }
  return undefined
}

/** A copy of `value` without one key. */
export function omit<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  const copy = { ...value }
  delete copy[key]
  return copy
}

/** Takes the rejection of a promise that will not be awaited, such as one returned by an async hook. */
export function ignoreRejection(value: unknown): void {
  try {
    const { then } = value as { then: (...args: unknown[]) => unknown }
    Reflect.apply(then, value, [undefined, () => {}])
  } catch {
    // There is no callable `then` to read, so there is nothing to wait for.
  }
}

/** The legacy `code` numbers of a DOMException for an abort and for a timeout. */
const DOM_ABORT_ERR = 20
const DOM_TIMEOUT_ERR = 23

/**
 * What a genuine DOMException says about itself: "cancelled" for an abort, "timeout" for a timeout, else undefined.
 * `name` and `code` of a DOMException are accessors on the platform's own prototype, so they are read by calling the
 * `code` getter of `DOMException.prototype` (the global class, never a property of the value) on the value. That
 * getter checks its receiver itself: a forged object, a proxy or a subclass with its own accessors is rejected or
 * ignored without any of the value's code running. Nothing is read from the value's own properties or prototype chain.
 */
export function domExceptionKind(target: unknown): "cancelled" | "timeout" | undefined {
  try {
    // Each step throws where there is nothing to read, or when the getter refuses the receiver.
    const { prototype } = (
      globalThis as unknown as { readonly DOMException: { readonly prototype: object } }
    ).DOMException
    const { get } = Reflect.getOwnPropertyDescriptor(prototype, "code") as PropertyDescriptor
    const code: unknown = (get as () => unknown).call(target)
    if (code === DOM_ABORT_ERR) return "cancelled"
    if (code === DOM_TIMEOUT_ERR) return "timeout"
  } catch {
    // Not a DOMException, or there is no DOMException here.
  }
  return undefined
}
