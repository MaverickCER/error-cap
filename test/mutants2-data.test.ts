import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ErrorDefinition, ParserContext } from "../src/index.js"

// The modules are loaded again inside each test, so module-level tables and patterns are built while
// the test runs.
async function load() {
  vi.resetModules()
  const [core, database, fetch, messages] = await Promise.all([
    import("../src/index.js"),
    import("../src/database/index.js"),
    import("../src/fetch/index.js"),
    import("../src/messages/index.js"),
  ])
  return { ...core, ...database, ...fetch, ...messages }
}

let m: Awaited<ReturnType<typeof load>>
beforeEach(async () => {
  m = await load()
})

/** A context that reads own members of an object, listed or not. */
const ctx = {
  inspect: (value: object) =>
    new Map(
      Object.getOwnPropertyNames(value).map((key) => [
        key,
        (value as Record<string, unknown>)[key],
      ]),
    ),
} as unknown as ParserContext

const DOCS = "https://maverickcer.github.io/error-cap/errors"

/** The fields an adapter chooses for one definition. */
const chosen = (d: ErrorDefinition) => ({
  namespace: d.namespace,
  code: d.shortCode,
  category: d.category,
  groups: d.groups,
  owner: d.owner,
  docs: d.docs,
  publicMessage: d.publicMessage,
  httpStatus: d.httpStatus,
  developerFix: d.developerFix,
  retry: d.retry,
  level: d.level,
  troubleshooting: d.troubleshooting && {
    text: d.troubleshooting.text,
    action: d.troubleshooting.action,
  },
})

describe("database definitions", () => {
  it("publishes every definition exactly", () => {
    const later = {
      text: "We are having trouble reaching our data service. Try again later.",
      action: "retry-later",
    }
    const together = { text: "Two changes happened at the same time. Try again.", action: "retry" }
    const conflicted = "The operation conflicted with another. Try again."
    const unknown = { retryable: "unknown" }
    const rows = [
      [
        "CONNECTION_FAILED",
        "database",
        "The data service is unavailable.",
        503,
        "Check the connection string, the network path and that the database is running.",
        unknown,
        later,
        "fatal",
      ],
      [
        "UNIQUE_VIOLATION",
        "conflict",
        "That value already exists.",
        409,
        "Look the value up first, or handle the conflict where the row is written.",
        { retryable: false },
        { text: "That value is already in use. Enter a different one.", action: "fix-input" },
      ],
      [
        "CONSTRAINT_VIOLATION",
        "integrity",
        "The data does not meet a requirement.",
        409,
        "Check the row against the table's constraints; diagnostics.originalCode names the driver code.",
        { retryable: false },
        { text: "Check the information you entered and try again.", action: "fix-input" },
      ],
      [
        "SERIALIZATION_FAILURE",
        "conflict",
        conflicted,
        409,
        "Run the transaction again; keep it short so conflicts are rare.",
        { retryable: true, reason: "serialization-failure" },
        together,
      ],
      [
        "DEADLOCK",
        "conflict",
        conflicted,
        409,
        "Run the transaction again, and take locks in the same order everywhere.",
        { retryable: true, reason: "deadlock" },
        together,
      ],
      [
        "RESOURCE_EXHAUSTED",
        "resource-exhausted",
        "The data service is out of resources.",
        503,
        "Raise the database's limit, or lower the load or the pool size.",
        unknown,
        later,
      ],
      [
        "BUSY",
        "unavailable",
        "The data service is busy.",
        503,
        "Retry after a short wait, or keep write transactions short.",
        unknown,
        later,
      ],
    ] as const
    expect(Object.keys(m.databaseErrors)).toEqual(rows.map(([code]) => code))
    for (const [
      code,
      category,
      publicMessage,
      httpStatus,
      developerFix,
      retry,
      troubleshooting,
      level,
    ] of rows) {
      const made = chosen(m.databaseErrors[code])
      expect(made, code).toMatchObject({
        namespace: "DATABASE",
        code,
        category,
        groups: ["database"],
        owner: "@maverickcer/error-cap/database",
        docs: `${DOCS}/DATABASE.${code}`,
        publicMessage,
        httpStatus,
        developerFix,
        troubleshooting,
      })
      expect(made.retry, code).toEqual(retry)
      if (level !== undefined) expect(made.level, code).toBe(level)
    }
  })

  const named = (driver: "sqlite" | "mysql", code: string) =>
    m.createDatabaseErrorParser({ driver }).parse({ code, errno: 1 }, ctx)?.definition.shortCode

  it("reads each SQLite family", () => {
    for (const code of ["UNIQUE", "PRIMARYKEY", "ROWID"])
      expect(named("sqlite", `SQLITE_CONSTRAINT_${code}`), code).toBe("UNIQUE_VIOLATION")
    expect(named("sqlite", "SQLITE_CONSTRAINT")).toBe("CONSTRAINT_VIOLATION")
    expect(named("sqlite", "SQLITE_CONSTRAINT_CHECK")).toBe("CONSTRAINT_VIOLATION")
    expect(named("sqlite", "SQLITE_BUSY_SNAPSHOT")).toBe("BUSY")
    expect(named("sqlite", "SQLITE_LOCKED")).toBe("BUSY")
    expect(named("sqlite", "SQLITE_CANTOPEN")).toBe("CONNECTION_FAILED")
  })

  it("reads each MySQL code", () => {
    const rows = {
      ER_DUP_ENTRY: "UNIQUE_VIOLATION",
      ER_DUP_ENTRY_WITH_KEY_NAME: "UNIQUE_VIOLATION",
      ER_DUP_KEY: "UNIQUE_VIOLATION",
      ER_DUP_UNIQUE: "UNIQUE_VIOLATION",
      ER_LOCK_DEADLOCK: "DEADLOCK",
      ER_NO_REFERENCED_ROW: "CONSTRAINT_VIOLATION",
      ER_NO_REFERENCED_ROW_2: "CONSTRAINT_VIOLATION",
      ER_ROW_IS_REFERENCED: "CONSTRAINT_VIOLATION",
      ER_ROW_IS_REFERENCED_2: "CONSTRAINT_VIOLATION",
      ER_BAD_NULL_ERROR: "CONSTRAINT_VIOLATION",
      PROTOCOL_CONNECTION_LOST: "CONNECTION_FAILED",
    }
    for (const [code, name] of Object.entries(rows)) expect(named("mysql", code), code).toBe(name)
  })
})

describe("network definitions", () => {
  it("publishes every definition exactly", () => {
    const rows = [
      [
        "CONNECTION_REFUSED",
        "The service could not be reached.",
        502,
        "Check that the service is running and listens on this host and port.",
      ],
      [
        "CONNECTION_RESET",
        "The connection was interrupted.",
        502,
        "Retry; when it repeats, check proxies, load balancers and timeouts between you and the service.",
      ],
      [
        "DNS_FAILED",
        "The service address could not be found.",
        502,
        "Check the host name for typos and that DNS can resolve it from this machine.",
      ],
      [
        "INVALID_URL",
        "The service address is not valid.",
        500,
        "Check the URL: it must be absolute and well formed, with a scheme such as https.",
      ],
    ] as const
    expect(Object.keys(m.networkErrors)).toEqual(rows.map(([code]) => code))
    for (const [code, publicMessage, httpStatus, developerFix] of rows)
      expect(chosen(m.networkErrors[code]), code).toMatchObject({
        namespace: "NETWORK",
        code,
        category: "network",
        groups: ["network"],
        owner: "@maverickcer/error-cap/fetch",
        docs: `${DOCS}/NETWORK.${code}`,
        publicMessage,
        httpStatus,
        developerFix,
        troubleshooting: {
          text: "We are having trouble contacting our server. Check your connection and try again later.",
          action: "check-connection",
        },
      })
  })

  const parse = (input: object) => m.createFetchErrorParser().parse(input, ctx)

  it("maps each system code on the error and on its cause", () => {
    const refused = m.networkErrors.CONNECTION_REFUSED
    const reset = m.networkErrors.CONNECTION_RESET
    const dns = m.networkErrors.DNS_FAILED
    const rows = [
      ["ECONNREFUSED", refused],
      ["ECONNRESET", reset],
      ["ENOTFOUND", dns],
      ["EAI_AGAIN", dns],
      ["ERR_INVALID_URL", m.networkErrors.INVALID_URL],
      ["ETIMEDOUT", m.CORE_TIMEOUT],
      ["UND_ERR_CONNECT_TIMEOUT", m.CORE_TIMEOUT],
      ["UND_ERR_HEADERS_TIMEOUT", m.CORE_TIMEOUT],
      ["UND_ERR_BODY_TIMEOUT", m.CORE_TIMEOUT],
      ["UND_ERR_SOCKET", reset],
      ["UND_ERR_CLOSED", reset],
      ["UND_ERR_ABORTED", m.CORE_CANCELLED],
    ] as const
    for (const [code, definition] of rows) {
      const hit = { definition, diagnostics: { source: "fetch", originalCode: code } }
      expect(parse({ code }), code).toStrictEqual(hit)
      expect(parse({ cause: { code } }), code).toStrictEqual(hit)
    }
  })

  it("recognizes the three browser fetch failures", () => {
    for (const message of [
      "Failed to fetch",
      "Load failed",
      "NetworkError when attempting to fetch resource.",
    ])
      expect(parse(new TypeError(message)), message).toStrictEqual({
        definition: m.networkErrors.CONNECTION_REFUSED,
        diagnostics: { source: "fetch", originalCode: "FAILED_TO_FETCH" },
      })
  })
})

describe("language tags", () => {
  it("accepts a whole tag only", () => {
    expect(m.canonicalTag("en")).toBe("en")
    expect(m.canonicalTag("en_GB")).toBe("en-gb")
    expect(m.canonicalTag("zh-Hant-TW")).toBe("zh-hant-tw")
    for (const bad of ["1en", "en!", "e", "en-!!"]) expect(m.canonicalTag(bad), bad).toBeUndefined()
  })
})

describe("message values", () => {
  it("resolves an error whose public parameters are null", () => {
    const resolver = m.createMessageResolver({
      messages: { "a.b": { en: "Order {id}." } },
      defaultLocale: "en",
    })
    const error = {
      public: { messageId: "a.b", message: "Order.", parameters: null },
    } as never
    expect(resolver.resolve(error, { values: { id: 7 } }).message).toBe("Order 7.")
  })
})
