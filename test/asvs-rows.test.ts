import { existsSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { normalizeError, toLogProperties } from "../src/index.js"
import { toHttpResponse, toProblemDetails, toProblemResponse } from "../src/http/index.js"

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8")
const built = () => normalizeError(new Error("x"))
const CSP = "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; sandbox"

describe("response headers keep a browser from reading an error body as content", () => {
  const problem = toProblemDetails(built())
  it.each([
    ["toHttpResponse", toHttpResponse(built()), "application/json; charset=utf-8"],
    ["toProblemResponse", toProblemResponse(problem), "application/problem+json; charset=utf-8"],
  ])("%s names its charset, forbids sniffing and sandboxes the body", (_name, response, type) => {
    expect(response.headers["content-type"]).toBe(type)
    expect(response.headers["x-content-type-options"]).toBe("nosniff")
    expect(response.headers["content-security-policy"]).toBe(CSP)
  })
})

describe("a link built from a base never uses a script or data scheme", () => {
  it.each([
    "javascript:alert(1)//",
    "JaVaScRiPt:x/",
    " data:text/html,",
    "vbscript:x/",
    "file:///x/",
  ])("drops %j", (base) => {
    const problem = toProblemDetails(built(), { typeBase: base, instance: base })
    expect(problem.type).toBe("about:blank")
    expect(problem.instance).toBeUndefined()
  })
  it("keeps an https base and a relative instance", () => {
    const problem = toProblemDetails(built(), {
      typeBase: "https://e.example/errors/",
      instance: "/orders/42",
    })
    expect(problem.type).toBe("https://e.example/errors/CORE.UNKNOWN")
    expect(problem.instance).toBe("/orders/42")
  })
})

describe("the component inventory", () => {
  const manifest = JSON.parse(read("../package.json")) as { dependencies?: object }
  const lock = JSON.parse(read("../package-lock.json")) as {
    packages: Record<string, { resolved?: string; link?: boolean }>
  }
  it("lists no runtime dependency", () => {
    expect(Object.keys(manifest.dependencies ?? {})).toEqual([])
  })
  it("resolves every locked component from the npm registry or a commit-pinned git source", () => {
    const elsewhere = Object.entries(lock.packages)
      .filter(([name, entry]) => name !== "" && entry.resolved !== undefined)
      .filter(
        ([, entry]) =>
          !/^(https:\/\/registry\.npmjs\.org\/|git\+[^#]+#[0-9a-f]{40}$)/.test(
            entry.resolved ?? "",
          ),
      )
      .map(([name]) => name)
    expect(elsewhere).toEqual([])
  })
  it("releases through the shared workflow that writes an SBOM, pinned by commit", () => {
    expect(existsSync(new URL("../package-lock.json", import.meta.url))).toBe(true)
    const workflow = read("../.github/workflows/release.yml")
    expect(workflow).toMatch(/release-npm-changesets\.yml@[0-9a-f]{40}/)
    expect(workflow).not.toMatch(/^\s*sbom:\s*false/m)
  })
})

describe("the log record a host app writes", () => {
  it("names what happened and keeps the correlation id", () => {
    const error = normalizeError(new Error("x"), { context: { correlationId: "req-7" } })
    const properties = toLogProperties(error)
    expect(properties).toMatchObject({ errorCode: "CORE.UNKNOWN", correlationId: "req-7" })
    expect(properties["errorCategory"]).toBe("unknown")
  })
})

describe("a logged time of day says which zone it is in", () => {
  const stamp = (timestamp: string) => () =>
    normalizeError(new Error("x"), { context: { timestamp } })
  it("refuses a time without UTC or an offset", () => {
    expect(stamp("2026-03-01T10:00:00")).toThrow(TypeError)
  })
  it.each(["2026-03-01T10:00:00Z", "2026-03-01T10:00:00+02:00", "2026-03-01"])(
    "accepts %s",
    (t) => {
      expect(stamp(t)).not.toThrow()
    },
  )
})

describe("strict transport security is the app's choice on error responses", () => {
  const value = "max-age=31536000; includeSubDomains"
  const problem = toProblemDetails(built())
  it("sends it from both response helpers when asked", () => {
    const sent = [
      toHttpResponse(built(), { strictTransportSecurity: value }),
      toProblemResponse(problem, { strictTransportSecurity: value }),
    ]
    for (const response of sent) expect(response.headers["strict-transport-security"]).toBe(value)
  })
  it("sends none by default and keeps line breaks out of it", () => {
    expect(toHttpResponse(built()).headers).not.toHaveProperty("strict-transport-security")
    const hostile = toHttpResponse(built(), { strictTransportSecurity: "max-age=1\r\nX: 1" })
    expect(hostile.headers["strict-transport-security"]).not.toMatch(/[\r\n]/)
  })
})

describe("markup in a thrown value never becomes markup in public text", () => {
  it("publishes the definition's plain text only", () => {
    const made = normalizeError(new Error("<img src=x onerror=alert(1)>"))
    expect(toHttpResponse(made).body.public.message).not.toContain("<")
  })
})

describe("an error response is not cached, framed or referred from", () => {
  const headers = toHttpResponse(built()).headers
  it("sends no-store", () => {
    expect(headers["cache-control"]).toBe("no-store")
  })
  it("sends no referrer", () => {
    expect(headers["referrer-policy"]).toBe("no-referrer")
  })
  it("allows no object, base or frame", () => {
    for (const part of ["default-src 'none'", "base-uri 'none'", "frame-ancestors 'none'"])
      expect(headers["content-security-policy"]).toContain(part)
  })
})
