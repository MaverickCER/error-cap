import { ownView } from "../built/index.js"
import { createDefinitionFactory } from "../definition-factory/index.js"
import type { ErrorParser, ParserContext, ParserResult } from "../parsers/index.js"

const LATER = {
  text: "We are having trouble reaching our data service. Try again later.",
  action: "retry-later",
} as const
const def = createDefinitionFactory({
  namespace: "DATABASE",
  groups: ["database"],
  owner: "@maverickcer/error-cap/database",
  fallbackTroubleshooting: LATER,
  statuses: {
    CONNECTION_FAILED: 503,
    UNIQUE_VIOLATION: 409,
    CONSTRAINT_VIOLATION: 409,
    SERIALIZATION_FAILURE: 409,
    DEADLOCK: 409,
    RESOURCE_EXHAUSTED: 503,
    BUSY: 503,
  },
  fixes: {
    CONNECTION_FAILED:
      "Check the connection string, the network path and that the database is running.",
    UNIQUE_VIOLATION: "Look the value up first, or handle the conflict where the row is written.",
    CONSTRAINT_VIOLATION:
      "Check the row against the table's constraints; diagnostics.originalCode names the driver code.",
    SERIALIZATION_FAILURE: "Run the transaction again; keep it short so conflicts are rare.",
    DEADLOCK: "Run the transaction again, and take locks in the same order everywhere.",
    RESOURCE_EXHAUSTED: "Raise the database's limit, or lower the load or the pool size.",
    BUSY: "Retry after a short wait, or keep write transactions short.",
  },
})

/**
 * The database definitions the parser can return: connection failure, unique and other constraint violations,
 * serialization failure, deadlock, resource exhaustion and busy.
 */
export const databaseErrors = Object.freeze({
  /** The connection to the database failed or was lost. */
  CONNECTION_FAILED: def(
    "CONNECTION_FAILED",
    "database",
    "The data service is unavailable.",
    { retryable: "unknown" },
    LATER,
    "fatal",
  ),
  /** A unique or primary key constraint rejected the value. */
  UNIQUE_VIOLATION: def(
    "UNIQUE_VIOLATION",
    "conflict",
    "That value already exists.",
    { retryable: false },
    { text: "That value is already in use. Enter a different one.", action: "fix-input" },
  ),
  /** A constraint other than unique rejected the data, such as a foreign key or not null. */
  CONSTRAINT_VIOLATION: def(
    "CONSTRAINT_VIOLATION",
    "integrity",
    "The data does not meet a requirement.",
    { retryable: false },
    { text: "Check the information you entered and try again.", action: "fix-input" },
  ),
  /** The transaction conflicted with another and can run again. */
  SERIALIZATION_FAILURE: def(
    "SERIALIZATION_FAILURE",
    "conflict",
    "The operation conflicted with another. Try again.",
    { retryable: true, reason: "serialization-failure" },
    { text: "Two changes happened at the same time. Try again.", action: "retry" },
  ),
  /** The database detected a deadlock and can run the transaction again. */
  DEADLOCK: def(
    "DEADLOCK",
    "conflict",
    "The operation conflicted with another. Try again.",
    { retryable: true, reason: "deadlock" },
    { text: "Two changes happened at the same time. Try again.", action: "retry" },
  ),
  /** The database ran out of a resource such as memory or connections. */
  RESOURCE_EXHAUSTED: def(
    "RESOURCE_EXHAUSTED",
    "resource-exhausted",
    "The data service is out of resources.",
  ),
  /** SQLite reported the database as busy or locked. */
  BUSY: def("BUSY", "unavailable", "The data service is busy."),
})

/** The database drivers whose error codes the parser understands. */
export type DatabaseDriver = "postgres" | "sqlite" | "mysql"

/**
 * The contract for a database that is not built in: it says whether a driver error is its own and which of the
 * database definitions it means. Check an implementation with the cases in `@maverickcer/error-cap/conformance`.
 */
export interface DatabaseErrorDriver {
  /** The contract version. */
  readonly contract: 1
  /** A lower-case name, used in the parser id and in diagnostics. */
  readonly name: string
  /**
   * The name in `databaseErrors` for a driver error, or undefined when the error is not this database's.
   * @param code - The error's own `code` string.
   * @param fields - The error's own data properties.
   */
  errorName(
    code: string,
    fields: ReadonlyMap<string, unknown>,
  ): keyof typeof databaseErrors | undefined
}

/** Options for {@link createDatabaseErrorParser}. */
export interface DatabaseParserOptions {
  /** The driver whose error codes to read. A bare SQLSTATE is ambiguous, so the caller names it. */
  readonly driver: DatabaseDriver | DatabaseErrorDriver
  /**
   * The parser id, shown in diagnostics and used to find the parser in a registry.
   * @defaultValue `database.<driver>`, for example "database.postgres".
   */
  readonly id?: string
  /**
   * The parser order. Parsers with a higher number run first.
   * @defaultValue 80
   */
  readonly priority?: number
}

type Name = keyof typeof databaseErrors

function postgres(code: string): Name | undefined {
  if (code === "23505") return "UNIQUE_VIOLATION"
  if (code === "40001") return "SERIALIZATION_FAILURE"
  if (code === "40P01") return "DEADLOCK"
  if (code.startsWith("23")) return "CONSTRAINT_VIOLATION"
  if (code.startsWith("08")) return "CONNECTION_FAILED"
  if (code.startsWith("53")) return "RESOURCE_EXHAUSTED"
  return undefined
}
// A rowid is a primary key, so its violation is a uniqueness one.
const SQLITE_UNIQUE: ReadonlySet<string> = new Set([
  "SQLITE_CONSTRAINT_UNIQUE",
  "SQLITE_CONSTRAINT_PRIMARYKEY",
  "SQLITE_CONSTRAINT_ROWID",
])

/** Matches a primary result code and its extended forms, such as `SQLITE_BUSY_SNAPSHOT`. */
const inFamily = (code: string, primary: string): boolean =>
  code === primary || code.startsWith(`${primary}_`)

function sqlite(code: string): Name | undefined {
  if (SQLITE_UNIQUE.has(code)) return "UNIQUE_VIOLATION"
  if (inFamily(code, "SQLITE_CONSTRAINT")) return "CONSTRAINT_VIOLATION"
  if (inFamily(code, "SQLITE_BUSY") || inFamily(code, "SQLITE_LOCKED")) return "BUSY"
  if (inFamily(code, "SQLITE_CANTOPEN")) return "CONNECTION_FAILED"
  return undefined
}

const MYSQL: ReadonlyMap<string, Name> = new Map<string, Name>([
  ["ER_DUP_ENTRY", "UNIQUE_VIOLATION"],
  ["ER_DUP_ENTRY_WITH_KEY_NAME", "UNIQUE_VIOLATION"],
  ["ER_DUP_KEY", "UNIQUE_VIOLATION"],
  ["ER_DUP_UNIQUE", "UNIQUE_VIOLATION"],
  ["ER_LOCK_DEADLOCK", "DEADLOCK"],
  ["ER_NO_REFERENCED_ROW", "CONSTRAINT_VIOLATION"],
  ["ER_NO_REFERENCED_ROW_2", "CONSTRAINT_VIOLATION"],
  ["ER_ROW_IS_REFERENCED", "CONSTRAINT_VIOLATION"],
  ["ER_ROW_IS_REFERENCED_2", "CONSTRAINT_VIOLATION"],
  ["ER_BAD_NULL_ERROR", "CONSTRAINT_VIOLATION"],
  ["PROTOCOL_CONNECTION_LOST", "CONNECTION_FAILED"],
])

const mysql = (code: string): Name | undefined => MYSQL.get(code)

function shapeMatches(
  driver: DatabaseDriver,
  code: string,
  props: ReadonlyMap<string, unknown>,
): boolean {
  switch (driver) {
    case "postgres":
      return (
        /^[0-9A-Z]{5}$/.test(code) &&
        ["severity", "routine", "constraint", "schema", "table"].some(
          (k) => typeof props.get(k) === "string",
        )
      )
    case "sqlite":
      // Every name it maps is in a `SQLITE_` family, so the code alone says whose it is.
      return true
    case "mysql":
      return typeof props.get("errno") === "number" || typeof props.get("sqlState") === "string"
  }
}

const TABLES = { postgres, sqlite, mysql } as const

/** A built-in database as a driver. */
function builtIn(name: DatabaseDriver): DatabaseErrorDriver {
  return {
    contract: 1,
    name,
    errorName: (code, fields) =>
      shapeMatches(name, code, fields) ? TABLES[name](code) : undefined,
  }
}

/** The driver the options name, or a TypeError saying what is missing. */
function driverOf(given: unknown): DatabaseErrorDriver {
  if (given === "postgres" || given === "sqlite" || given === "mysql") return builtIn(given)
  const own = given as Partial<DatabaseErrorDriver> | null | undefined
  if (typeof own === "object" && own !== null) {
    const missing = [
      ...(own.contract === 1 ? [] : ["contract: 1"]),
      ...(typeof own.name === "string" && /^[a-z][a-z0-9-]*$/.test(own.name) ? [] : ["name"]),
      ...(typeof own.errorName === "function" ? [] : ["errorName"]),
    ]
    if (missing.length === 0) return own as DatabaseErrorDriver
    throw Object.assign(
      new TypeError(`CORE.INVALID_INPUT: the database driver is missing ${missing.join(", ")}.`),
      { code: "CORE.INVALID_INPUT" },
    )
  }
  throw new TypeError(
    'createDatabaseErrorParser needs { driver: "postgres" | "sqlite" | "mysql" | DatabaseErrorDriver }.',
  )
}

function find(
  input: unknown,
  ctx: ParserContext,
  driver: DatabaseErrorDriver,
): { code: string; name: Name; props: ReadonlyMap<string, unknown> } | undefined {
  if (typeof input !== "object" || !input) return undefined
  const props = ctx.inspect(input)
  const code = props.get("code")
  if (typeof code !== "string") return undefined
  const name = driver.errorName(code, props)
  // No definition is named "undefined", so no answer from the driver is no match.
  return Object.hasOwn(databaseErrors, name as Name)
    ? { code, name: name as Name, props }
    : undefined
}

/** The definitions the database parser can return. */
export type DatabaseDefinition = (typeof databaseErrors)[keyof typeof databaseErrors]

/**
 * Creates a parser for structured driver errors from Postgres, SQLite or MySQL. SQL text, parameters and the
 * Postgres `detail` field are never read. Use it so a duplicate key becomes a stable, user-safe conflict error.
 *
 * @param options - The driver to read and, optionally, the parser id and priority.
 * @returns A parser to pass to `createNormalizer` in the `parsers` option.
 * @throws TypeError when `driver` is missing, is not one of the three names, or is a driver that lacks a member.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * Only the constraint, table and schema names go to diagnostics, as metadata. They never reach the public data.
 * @example
 * ```ts
 * import { createNormalizer } from "@maverickcer/error-cap"
 * import { createDatabaseErrorParser } from "@maverickcer/error-cap/database"
 *
 * const normalizer = createNormalizer({ parsers: [createDatabaseErrorParser({ driver: "postgres" })] })
 * const failure = Object.assign(new Error("duplicate key"), {
 *   code: "23505",
 *   severity: "ERROR",
 *   constraint: "users_email_key",
 * })
 * console.log(normalizer.normalize(failure).identity.code) // "DATABASE.UNIQUE_VIOLATION"
 * ```
 */

export function createDatabaseErrorParser(
  options: DatabaseParserOptions,
): ErrorParser<DatabaseDefinition> {
  options = ownView(options)
  const driver = driverOf((options as Partial<DatabaseParserOptions> | undefined)?.driver)
  return {
    contract: 1,
    produces: Object.values(databaseErrors),
    id: options.id ?? `database.${driver.name}`,
    priority: options.priority ?? 80,
    match: (input, ctx) => find(input, ctx, driver) !== undefined,
    parse: (input, ctx): ParserResult | undefined => {
      const found = find(input, ctx, driver)
      if (found === undefined) return undefined
      const metadata: Record<string, string> = { driver: driver.name }
      for (const key of ["constraint", "table", "schema"]) {
        const value = found.props.get(key)
        if (typeof value === "string") metadata[key] = value
      }
      return {
        definition: databaseErrors[found.name],
        diagnostics: { provider: driver.name, originalCode: found.code, metadata },
      }
    },
  }
}
