import type { NormalizedError } from "../types/index.js"

/**
 * The mark of an error this library built. It is a non-enumerable property keyed by a registry symbol, so a second copy
 * of the package (another entry, or the CommonJS build beside the ES build) reads it, and it never reaches JSON, a
 * structured clone or an object spread.
 */
const BUILT = Symbol.for("error-cap.built")

/** The mark of an error that `definition.create` made. Only such an error may publish its own parameters and details. */
export const CREATED = Symbol.for("error-cap.created")

/** `Object.defineProperty` with a descriptor that inherits nothing, so no inherited `get` or `set` is part of it. */
export function define(target: object, key: PropertyKey, descriptor: PropertyDescriptor): void {
  Object.defineProperty(target, key, Object.setPrototypeOf(descriptor, null) as PropertyDescriptor)
}

// One entry for each link of a prototype chain that is read, so the walk cannot go on for ever.
const PROTOTYPE_STEPS: readonly undefined[] = Array.from({ length: 100 })

/** `source[key]`, except that a value only `Object.prototype` holds is not there. */
export function ownRead(source: object, key: PropertyKey): unknown {
  let link: object | null = source
  // A proxy can answer with a new prototype for ever, so the walk is bounded.
  for (const step of PROTOTYPE_STEPS) {
    void step // only the count matters
    if (link === null) break
    if (link !== source && Reflect.getPrototypeOf(link) === null) break
    if (Object.prototype.hasOwnProperty.call(link, key)) return Reflect.get(link, key, source)
    link = Reflect.getPrototypeOf(link)
  }
  return undefined
}

/**
 * `source` read through {@link ownRead}; a class's method stays bound to `source`. A view is for the library's own reads: an app's function gets `source` itself.
 */
export const ownView = <T>(source: T): T => {
  if (typeof source !== "object" || source === null) return source
  const get = (target: object, key: PropertyKey): unknown => {
    const value = ownRead(target, key)
    const own = Object.prototype.hasOwnProperty.call(target, key)
    return typeof value === "function" && !own ? (value.bind(target) as unknown) : value
  }
  try {
    // Throws for a revoked proxy, which no view can be made of.
    Reflect.getPrototypeOf(source as object)
  } catch {
    return Object.create(null) as T
  }
  return new Proxy(source as object, Object.setPrototypeOf({ get }, null) as object) as T
}

/** Marks `value` as built and returns it. Call it before the value is frozen. */
export function markBuilt<T extends object>(value: T): T {
  define(value, BUILT, { value: true, enumerable: false })
  return value
}

/**
 * The `value` or `get` a property descriptor itself carries. A missing descriptor, and a member it does not have,
 * give undefined: a member inherited from `Object.prototype` is never taken for the property's.
 */
export function described(d: PropertyDescriptor | undefined, member: "value" | "get"): unknown {
  return d !== undefined && Object.prototype.hasOwnProperty.call(d, member) ? d[member] : undefined
}

/** True for the descriptor of a data property. */
export function isData(d: PropertyDescriptor | undefined): d is PropertyDescriptor {
  return d !== undefined && Object.prototype.hasOwnProperty.call(d, "value")
}

/** The value of an own data property; an accessor, a missing key or a hostile proxy reads as undefined, and no getter runs. */
function ownValue(target: unknown, key: PropertyKey): unknown {
  try {
    if (typeof target === "object") {
      // `null` throws here.
      return described(Reflect.getOwnPropertyDescriptor(target as object, key), "value")
    }
  } catch {
    // Nothing here can be read.
  }
  return undefined
}

/**
 * True for something with the identity, public block and causes every normalized error has. A shape test, not a
 * trust test. It reads own data properties only, so no getter runs.
 */
export function isNormalizedError(value: unknown): value is NormalizedError {
  return (
    typeof ownValue(ownValue(value, "identity"), "code") === "string" &&
    typeof ownValue(ownValue(value, "public"), "message") === "string" &&
    Array.isArray(ownValue(value, "causes"))
  )
}

/** True only for an error this library built. */
export function isBuiltError(value: unknown): value is NormalizedError {
  return isNormalizedError(value) && ownValue(value, BUILT) === true
}

/** True when `value` carries the mark `definition.create` sets, as an own property. */
export function isCreatedError(value: unknown): boolean {
  return ownValue(value, CREATED) === true
}

/** A frozen copy `copy` of `source` that is built when `source` is. A copy of an unbuilt error stays unbuilt. */
export function keepMark<T extends NormalizedError>(source: NormalizedError, copy: T): T {
  return Object.freeze(isBuiltError(source) ? markBuilt(copy) : copy)
}
