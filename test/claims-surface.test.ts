import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { build } from "tsup"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import {
  CORE_UNKNOWN,
  coreErrors,
  defineError,
  fail,
  normalizeError,
  planErrorReport,
  toOtelAttributes,
} from "../src/index.js"
import { ERROR_DOCS_BASE } from "../src/definitions/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"
import { runCli } from "../src/docs/run.js"
import { attachSourceSnippet } from "../src/node/index.js"
import type { NormalizedError } from "../src/index.js"
import { tempDir } from "./temp-dir.js"
import { readSource, REPO } from "./repo-source.js"

const root = path.resolve(import.meta.dirname, "..")

const Missing = defineError({
  namespace: "SHOP",
  code: "MISSING",
  category: "not-found",
  title: "Order not found",
  publicMessage: "No such order.",
  troubleshooting: null,
  retry: { retryable: false },
  httpStatus: 404,
})

describe("every problem body has a title", () => {
  it("title with and without typeBase", () => {
    const [, error] = fail(Missing)
    expect(toProblemDetails(error, { status: 404 }).title).toBe("Not Found")
    expect(toProblemDetails(error, { status: 599 }).title).toBe("Server Error")
    expect(toProblemDetails(error, { status: 418 }).title).toBe("Client Error")
    const typed = toProblemDetails(error, {
      status: 404,
      typeBase: "https://docs.example/errors/",
      definitions: [Missing],
    })
    expect(typed.title).toBe("Order not found")
    expect(typed.type).toBe("https://docs.example/errors/SHOP.MISSING")
    const untitled = toProblemDetails(error, { status: 404, typeBase: "https://docs.example/e/" })
    expect(untitled.title).toBe("Not Found")
    for (const status of [200, 301, 404, 500, 599]) {
      const title = toProblemDetails(error, { status }).title
      expect(typeof title).toBe("string")
      expect(title.length).toBeGreaterThan(0)
    }
  })
})

describe("every error-cap definition has an httpStatus", () => {
  it("core statuses", () => {
    const all = Object.entries(coreErrors)
    expect(all.length).toBeGreaterThan(0)
    for (const [name, definition] of all) {
      const status = definition.httpStatus
      expect(Number.isInteger(status), name).toBe(true)
      expect(status as number, name).toBeGreaterThanOrEqual(100)
      expect(status as number, name).toBeLessThanOrEqual(599)
    }
  })
})

describe("a problem body follows RFC 9457 title and detail", () => {
  it("about:blank carries the status phrase", () => {
    const [, error] = fail(Missing)
    const body = toProblemDetails(error, { status: 404 })
    expect(body.type).toBe("about:blank")
    expect(body.title).toBe("Not Found")
    expect(body.status).toBe(404)
    expect(body.detail).toBe(error.public.message)
    expect(body.code).toBe("SHOP.MISSING")
  })
})

describe("problem extensions cannot overwrite a member", () => {
  it("reserved extension names throw", () => {
    const [, error] = fail(Missing)
    const reserved = [
      "type",
      "title",
      "status",
      "detail",
      "instance",
      "code",
      "category",
      "messageId",
      "nextStep",
      "parameters",
      "errors",
      "retryAfterSeconds",
      "retryable",
      "constructor",
      "prototype",
    ]
    for (const name of reserved)
      expect(
        () => toProblemDetails(error, { status: 404, extensions: { [name]: "x" } }),
        name,
      ).toThrow(TypeError)
    expect(() =>
      toProblemDetails(error, { status: 404, extensions: JSON.parse('{"__proto__": 1}') }),
    ).toThrow(TypeError)
    const fine = toProblemDetails(error, { status: 404, extensions: { traceId: "t-1" } })
    expect(fine["traceId"]).toBe("t-1")
    expect(fine.title).toBe("Not Found")
  })
})

describe("error.type is the code", () => {
  it("OpenTelemetry attributes", () => {
    const [, error] = fail(Missing, { cause: new Error("OTEL-TEXT") })
    expect(toOtelAttributes(error)).toEqual({ "error.type": "SHOP.MISSING" })
    const withException = toOtelAttributes(error, { exception: true })
    expect(withException["error.type"]).toBe("SHOP.MISSING")
    expect(JSON.stringify(withException)).not.toContain("OTEL-TEXT")
    const unbuilt = JSON.parse(JSON.stringify(error)) as NormalizedError
    expect(toOtelAttributes(unbuilt)["error.type"]).toBe(CORE_UNKNOWN.identity.code)
    const full = toOtelAttributes(
      normalizeError(new TypeError("full text"), { diagnostics: "full" }),
      {
        exception: true,
      },
    )
    expect(full["exception.type"]).toBe("TypeError")
    expect(full["exception.message"]).toContain("full text")
  })
})

describe("report --check fails on drift and writes nothing", () => {
  it("report plan and command", async () => {
    const work = tempDir("error-cap-claims-report-")
    vi.spyOn(console, "log").mockImplementation(() => undefined)
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    try {
      const definitions = path.join(work, "defs.mjs")
      writeFileSync(definitions, "export default []\n")
      const out = path.join(work, "out")
      const args = (mode: string): string[] => [
        "report",
        "--definitions",
        definitions,
        "--out",
        out,
        mode,
      ]
      expect(await runCli(args("--check"))).toBe(1)
      expect(existsSync(out)).toBe(false)
      expect(await runCli(args("--write"))).toBe(0)
      const files = planErrorReport({ package: "package", sources: [] }).files
      expect(readdirSync(out).sort()).toEqual([
        "ERRORS.md",
        "errors",
        "errors.json",
        "problem-details.schema.json",
      ])
      expect(await runCli(args("--check"))).toBe(0)
      writeFileSync(path.join(out, "ERRORS.md"), "edited by hand\n")
      rmSync(path.join(out, "errors.json"))
      expect(await runCli(args("--check"))).toBe(1)
      expect(readFileSync(path.join(out, "ERRORS.md"), "utf8")).toBe("edited by hand\n")
      expect(existsSync(path.join(out, "errors.json"))).toBe(false)
      expect(files.length).toBeGreaterThan(3)
    } finally {
      vi.restoreAllMocks()
      rmSync(work, { recursive: true, force: true })
    }
  })
})

describe("./node opens no file itself", () => {
  it("no node file imports in ./node", async () => {
    const dir = path.join(REPO, "src/node")
    // Only source files.
    for (const name of readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
      const text = readSource(path.join(dir, name))
      const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")
      expect(code, name).not.toMatch(
        /from\s+"(?:node:)?(?:fs|fs\/promises|child_process|net|http|https)"/,
      )
      expect(code, name).not.toMatch(
        /\b(?:readFile|readFileSync|createReadStream|openSync|open)\s*\(/,
      )
      expect(code, name).not.toMatch(/\bimport\s*\(/)
    }
    const [, error] = fail(Missing)
    const forged = {
      ...error,
      diagnostics: { origin: { file: "/etc/hostname", line: 1, column: 1 } },
    } as NormalizedError
    const read = vi.fn<(file: string) => Promise<string | undefined>>(async () => undefined)
    const result = await attachSourceSnippet(forged, { read })
    expect(result).toBe(forged)
    expect(read.mock.calls.every(([file]) => file === "/etc/hostname")).toBe(true)
  })
})

describe("toHttpResponse sends no context but the correlation id, and no causes or aggregate", () => {
  it("HTTP body members", () => {
    const [, child] = fail(Missing)
    const [, error] = fail(
      Missing,
      { cause: new Error("HTTP-CAUSE"), aggregate: [child], metadata: { note: "HTTP-META" } },
      {
        context: { correlationId: "corr-1", requestId: "req-1", operation: "op-1" },
        groups: ["shop:orders"],
      },
    )
    expect(error.causes.length + (error.aggregate?.errors.length ?? 0)).toBeGreaterThan(0)
    const response = toHttpResponse(error, { status: 404 })
    const text = JSON.stringify(response.body)
    const body = response.body as unknown as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(
      [
        "category",
        "causes",
        "context",
        "groups",
        "identity",
        "level",
        "public",
        "retry",
        "schemaVersion",
      ].sort(),
    )
    expect(body["context"]).toEqual({ correlationId: "corr-1" })
    expect(body["causes"]).toEqual([])
    expect(body["groups"]).toEqual([])
    expect(text).not.toContain("req-1")
    expect(text).not.toContain("op-1")
    expect(text).not.toContain("HTTP-CAUSE")
    expect(text).not.toContain("HTTP-META")
    expect(text).not.toContain("shop:orders")
  })
})

describe("every error-cap code has a fix, docs link and page", () => {
  it("the core catalog is complete", () => {
    const plan = planErrorReport({ package: "error-cap", sources: [] })
    const paths = plan.files.map((f) => f.path)
    for (const [short, definition] of Object.entries(coreErrors)) {
      const code = `CORE.${short}`
      expect(definition.docs, code).toBe(`${ERROR_DOCS_BASE}/${code}`)
      expect(definition.developerFix, code).toEqual(expect.any(String))
      expect((definition.developerFix ?? "").length, code).toBeGreaterThan(10)
      expect(paths, code).toContain(`errors/${code}.md`)
      const page = plan.files.find((f) => f.path === `errors/${code}.md`)
      expect(page?.text, code).toContain("What the developer does")
    }
  })
})

describe("Nothing is sent anywhere", () => {
  it("no source file sends data or reads the environment", () => {
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name)
        return statSync(full).isDirectory() ? files(full) : full.endsWith(".ts") ? [full] : []
      })
    const banned =
      /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|\b(?:process|Deno)\.env\b|import\.meta\.env|from\s+"(?:node:)?(?:http|https|http2|net|tls|dgram|dns|child_process|worker_threads|cluster)"/
    const all = files(path.join(REPO, "src"))
    expect(all.length).toBeGreaterThan(20)
    for (const file of all) {
      const code = readSource(file)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "")
      expect(code, file).not.toMatch(banned)
    }
  })
})

describe("the runtime smoke", () => {
  let work = ""
  beforeAll(async () => {
    work = tempDir("error-cap-claims-smoke-")
    await build({
      entry: { index: path.join(root, "src/index.ts") },
      outDir: work,
      format: ["esm"],
      splitting: false,
      dts: false,
      silent: true,
      config: false,
    })
    const smoke = readFileSync(path.join(root, "test/runtimes/smoke.mjs"), "utf8")
    writeFileSync(
      path.join(work, "smoke.mjs"),
      smoke.replace('"../../dist/index.js"', '"./index.js"'),
    )
    writeFileSync(path.join(work, "package.json"), '{ "type": "module" }')
  }, 120_000)
  afterAll(() => rmSync(work, { recursive: true, force: true }))

  it("claimed runtimes work: smoke.mjs on the running Node", () => {
    expect(Number(process.versions.node.split(".")[0])).toBeGreaterThanOrEqual(22)
    const out = execFileSync(process.execPath, [path.join(work, "smoke.mjs")], { encoding: "utf8" })
    expect(out.trim()).toBe("node OK CORE.TIMEOUT")
  })
})

describe("every examples program runs as shown", () => {
  it("the refund demo output matches the README", () => {
    const out = execFileSync(
      process.execPath,
      [path.join(root, "scripts/check-readme-example-fresh.mjs")],
      {
        cwd: root,
        encoding: "utf8",
        timeout: 120_000,
      },
    )
    expect(out).toContain("README example is fresh.")
  }, 150_000)
})
