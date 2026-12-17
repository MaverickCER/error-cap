import { dirname, join } from "node:path"
import { describe, expect, it } from "vitest"
import * as entry from "../src/result-entry/index.js"
import * as root from "../src/index.js"
import { readSource } from "./repo-source.js"

/** Every file under src that the entry reaches through its import and export statements, type-only ones included. */
function graph(start: string): Set<string> {
  const seen = new Set<string>()
  const visit = (file: string): void => {
    if (seen.has(file)) return
    seen.add(file)
    const text = readSource(join("src", file))
    for (const m of text.matchAll(/(?:from|import)\s+"(\.[^"]+)\.js"/g))
      visit(join(dirname(file), `${m[1] as string}.ts`))
  }
  visit(start)
  return seen
}

describe("the result entry", () => {
  it("never reaches the normalizer, parsers, the serializer or the report", () => {
    const reached = [...graph("result-entry/index.ts")]
    for (const banned of [
      "normalize/normalize.ts",
      "parsers/parsers.ts",
      "serialization/serialization.ts",
      "origin/origin.ts",
      "report/report.ts",
      "messages/messages.ts",
      "try-catch/try-catch.ts",
      "client/client.ts",
      "enrich/enrich.ts",
      "store/store.ts",
    ])
      expect(reached).not.toContain(banned)
    expect(reached).toContain("build-error/build.ts")
  })

  it("holds the same objects as the root", () => {
    for (const name of Object.keys(entry) as (keyof typeof entry)[])
      expect(root[name as keyof typeof root], name).toBe(entry[name])
  })

  it("names the code a guarded throw gets, and keeps no text of it", async () => {
    const Named = entry.defineError({
      namespace: "ENTRY",
      code: "STORE_FAILED",
      category: "database",
      audience: "maintainer",
    })
    const [, error] = await entry.guard(
      async () => {
        throw Object.assign(new Error("password=hunter2"), { code: "E_IO" })
      },
      { definition: Named },
    )
    expect(error?.identity.code).toBe("ENTRY.STORE_FAILED")
    expect(JSON.stringify(error)).not.toContain("hunter2")
    expect(error?.diagnostics).toMatchObject({ thrownType: "Error", originalCode: "E_IO" })
  })

  it("matches a thrown class by code or alias, and rebuilds a stored error", () => {
    const Old = entry.defineError({
      namespace: "ENTRY",
      code: "NOT_READY",
      alias: "ENV_NOT_READY",
      category: "configuration",
      publicMessage: "Not ready: {reason}.",
      parameters: { reason: { type: "enum", values: ["missing"] } },
      troubleshooting: null,
    })
    class NotReady extends Error {
      code = "ENV_NOT_READY"
      parameters = { reason: "missing", ignored: "x" }
    }
    const thrown = new NotReady("secret text")
    expect(entry.hasCode(thrown, Old)).toBe(true)
    expect(entry.hasCode({ identity: { code: "ENTRY.NOT_READY" } }, Old)).toBe(true)
    expect(entry.hasCode(null, Old)).toBe(false)
    const built = entry.rebuildError(thrown, [Old])
    expect(built.identity.code).toBe("ENTRY.NOT_READY")
    expect(built.public.message).toBe("Not ready: missing.")
    expect(built.public.parameters).toEqual({ reason: "missing" })
    expect(JSON.stringify(built)).not.toContain("secret text")
    const stored = JSON.parse(JSON.stringify(built)) as unknown
    expect(entry.isBuiltError(stored)).toBe(false)
    expect(entry.rebuildError(stored, [Old]).identity.code).toBe("ENTRY.NOT_READY")
    expect(entry.rebuildError("x").identity.code).toBe("CORE.UNKNOWN")
    expect(entry.rebuildError({ code: "OTHER.X" }).diagnostics?.originalCode).toBe("OTHER.X")
  })
})
