import { define } from "../built/index.js"
import type { ErrorDefinition } from "../definitions/index.js"
import type {
  PublicFieldProblem,
  ResourceLimits,
  RetryMetadata,
  TruncationRecord,
} from "../types/index.js"

/**
 * What a parser may use to read an unknown value safely.
 * Every reader skips getters and shares one property budget with the rest of the pass.
 */
export interface ParserContext {
  /** The resolved resource limits for this normalization pass. */
  readonly limits: ResourceLimits
  /** Own data properties of an object, read without invoking getters. Bounded by the shared property budget. */
  inspect(value: unknown): ReadonlyMap<string, unknown>
  /** Own array elements read without invoking getters, or undefined when the value is not an array. */
  readArray(value: unknown, max?: number): readonly unknown[] | undefined
  /** Length of an own array, or undefined when the value is not an array. */
  arrayLength(value: unknown): number | undefined
  /** Registered definition lookup for this normalizer. */
  findDefinition(code: string, version?: number): ErrorDefinition | undefined
}

/**
 * What a parser returns for a value it recognizes.
 * Only `definition` is required; the rest add facts for this one occurrence.
 */
export interface ParserResult {
  /** The identity, category, public message and default retry come from this definition. */
  readonly definition: ErrorDefinition
  /** Values for the definition's declared parameters. Only those that fit their declarations are public. */
  readonly parameters?: Readonly<Record<string, unknown>>
  /** The failing fields. Paths and codes are reduced to the publishable form. */
  readonly fields?: readonly PublicFieldProblem[]
  /** Extra facts about this failure, kept in `diagnostics.metadata`. They never reach a client. */
  readonly details?: Readonly<Record<string, unknown>>
  /** Retry advice for this occurrence. Replaces the definition's default retry. */
  readonly retry?: RetryMetadata
  /** Server-side detail for this occurrence. It never reaches a client. */
  readonly diagnostics?: {
    /** The original message of the thrown value. */
    readonly message?: string
    /** Where the error came from, such as a library or call site. */
    readonly source?: string
    /** The service or library that raised the error, such as `stripe`. */
    readonly provider?: string
    /** The code the provider used before normalization. */
    readonly originalCode?: string | undefined
    /** A developer instruction for this occurrence. */
    readonly fix?: string
    /** Extra key-value facts for diagnostics. They must not repeat the thrown value's text. */
    readonly metadata?: Readonly<Record<string, unknown>>
    /** Facts that repeat the thrown value's own text. Kept only with `diagnostics: "full"`. */
    readonly thrownMetadata?: Readonly<Record<string, unknown>>
  }
  /** Information the parser dropped, recorded on the node so the loss is visible. */
  readonly truncations?: readonly TruncationRecord[]
  /** Replaces the structurally found causes when present. */
  readonly causes?: readonly unknown[]
  /** Replaces the structurally found aggregate children when present. */
  readonly aggregate?: readonly unknown[]
}

/**
 * Recognizes one kind of thrown value and maps it to a definition.
 * Register parsers with `createParserRegistry` or the `parsers` option of `createNormalizer`.
 * A parser that throws or returns invalid output is skipped, and the next one runs.
 */
export interface ErrorParser<D extends ErrorDefinition = ErrorDefinition> {
  /** The contract version. */
  readonly contract: 1
  /** The definitions this parser can return. Lets `tryCatch` type its errors. */
  readonly produces?: readonly D[]
  /** Stable identifier, unique within a registry. */
  readonly id: string
  /** Higher runs first. Ties break by id in code-unit order. */
  readonly priority: number
  /** Returns true when this parser should try to read the value. Keep it cheap and side-effect free. */
  match(input: unknown, context: ParserContext): boolean
  /** Returns the result for a matched value, or undefined to let the next parser try. */
  parse(input: unknown, context: ParserContext): ParserResult | undefined
}

const ID = /^[a-z][a-z0-9._:-]{0,63}$/

const REGISTRY_BRAND = Symbol.for("error-cap.parser-registry")

/**
 * True for a registry made by any copy of this package: the brand and the one method normalization calls. An `instanceof`
 * test fails across the ES and CommonJS builds, which each hold their own class.
 */
export function isParserRegistry(value: unknown): value is ParserRegistry {
  try {
    return (
      // `null` throws at the first read.
      typeof value === "object" &&
      Reflect.get(value as object, REGISTRY_BRAND) === true &&
      typeof Reflect.get(value as object, "snapshot") === "function"
    )
  } catch {
    return false
  }
}

/** Instance-scoped parser registry. Normalization works from a frozen snapshot. */
export class ParserRegistry {
  // Declared without an initializer and set in the constructor, so the build keeps no class-field helper.
  declare private readonly parsers: Map<string, ErrorParser>
  constructor(initial: readonly ErrorParser[] = []) {
    this.parsers = new Map<string, ErrorParser>()
    define(this, REGISTRY_BRAND, { value: true, enumerable: false })
    for (const parser of initial) this.register(parser)
  }
  /**
   * Adds a parser. Throws `TypeError` for a bad id, missing functions, a non-finite priority or a duplicate id.
   * @param parser - The parser to add.
   * @returns This registry, so calls chain.
   */
  register(parser: ErrorParser): this {
    if (
      typeof parser !== "object" ||
      parser === null ||
      typeof parser.id !== "string" ||
      !ID.test(parser.id)
    ) {
      throw new TypeError("A parser needs an id of lower-case letters, digits and . _ : -.")
    }
    const missing = [
      ...(parser.contract === 1 ? [] : ["contract: 1"]),
      ...(typeof parser.match === "function" ? [] : ["match"]),
      ...(typeof parser.parse === "function" ? [] : ["parse"]),
    ]
    if (missing.length > 0)
      throw Object.assign(
        new TypeError(
          `CORE.INVALID_INPUT: parser "${parser.id}" is missing ${missing.join(", ")}.`,
        ),
        { code: "CORE.INVALID_INPUT" },
      )
    if (!Number.isFinite(parser.priority))
      throw new TypeError(`Parser "${parser.id}" needs a finite priority.`)
    if (this.parsers.has(parser.id))
      throw new TypeError(`Parser "${parser.id}" is already registered.`)
    this.parsers.set(parser.id, parser)
    return this
  }
  /**
   * Removes a parser by id.
   * @param id - The parser id.
   * @returns True when a parser was removed.
   */
  remove(id: string): boolean {
    return this.parsers.delete(id)
  }
  /**
   * Checks whether a parser id is registered.
   * @param id - The parser id.
   * @returns True when the id is registered.
   */
  has(id: string): boolean {
    return this.parsers.has(id)
  }
  /** Parsers in resolution order: priority descending, then id ascending. */
  snapshot(): readonly ErrorParser[] {
    // The default sort is code-unit order, and the stable priority sort keeps it for ties.
    const list = [...this.parsers.keys()].sort().map((id) => this.parsers.get(id) as ErrorParser)
    list.sort((a, b) => b.priority - a.priority)
    return Object.freeze(list)
  }
}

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
export function createParserRegistry(initial: readonly ErrorParser[] = []): ParserRegistry {
  return new ParserRegistry(initial)
}
