import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { coreErrors, type ErrorDefinition } from "../src/index.js"
import { ERROR_DOCS_BASE } from "../src/definitions/index.js"
import { databaseErrors } from "../src/database/index.js"
import { networkErrors } from "../src/fetch/index.js"
import { stripeErrors } from "../src/stripe/index.js"
import { VALIDATION_INVALID_INPUT } from "../src/standard-schema/index.js"
import { planErrorReport } from "../src/index.js"
import { runCli } from "../src/docs/run.js"
import { attachSourceSnippet } from "../src/node/index.js"
import { normalizeError } from "../src/index.js"
import { tempDir } from "./temp-dir.js"
import { readSource } from "./repo-source.js"

const run = (file: string): string =>
  execFileSync(process.execPath, [file], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })

function needDist(): void {
  if (!existsSync("dist/index.js") || !existsSync("dist/index.cjs"))
    throw new Error("dist/ is missing: run `npm run build` before the tests.")
}

describe("every program in examples/ runs as shown", () => {
  const dirs = readdirSync("examples").filter((d) => statSync(join("examples", d)).isDirectory())
  it("has the examples the README and docs name", () => {
    expect(dirs.sort()).toEqual(["field-errors", "problem-response", "refund"])
  })
  for (const dir of ["field-errors", "problem-response"]) {
    it(`examples/${dir}/demo.mjs prints exactly expected.txt`, () => {
      needDist()
      expect(run(join("examples", dir, "demo.mjs"))).toBe(
        readFileSync(join("examples", dir, "expected.txt"), "utf8"),
      )
    })
  }
  it("examples/refund/demo.mjs prints exactly what the README shows", () => {
    needDist()
    const readme = readFileSync("README.md", "utf8").replaceAll("\r\n", "\n")
    const start =
      readme.indexOf("$ node examples/refund/demo.mjs\n") +
      "$ node examples/refund/demo.mjs\n".length
    const shown = readme.slice(start, readme.indexOf("\n```", start)) + "\n"
    expect(run("examples/refund/demo.mjs")).toBe(shown)
  })
})

describe("the built ESM and CJS copies agree", () => {
  it("an error built by ESM is recognized and published by CJS, and the other way round", () => {
    needDist()
    const dir = tempDir("ec-cross-")
    try {
      const root = process.cwd()
      writeFileSync(
        join(dir, "cross.cjs"),
        `
const cjs = require(${JSON.stringify(join(root, "dist/index.cjs"))})
const cjsHttp = require(${JSON.stringify(join(root, "dist/http.cjs"))})
const cjsResult = require(${JSON.stringify(join(root, "dist/result.cjs"))})
import(${JSON.stringify(join(root, "dist/index.js"))}).then(async (esm) => {
  const esmResult = await import(${JSON.stringify(join(root, "dist/result.js"))})
  const def = esm.defineError({ namespace: "X", code: "ONE", category: "unavailable", groups: ["x"],
    publicMessage: "Public.", troubleshooting: null, developerFix: "Fix it." })
  const [, fromEsm] = await esm.tryCatch(() => { throw Object.assign(new Error("secret@example.com"), { code: "X.ONE" }) }, { definitions: [def] })
  const [, fromCjs] = await cjs.tryCatch(() => { throw Object.assign(new Error("secret@example.com"), { code: "X.ONE" }) }, { definitions: [def] })
  const out = {
    esmBuiltSeenByCjs: cjs.isBuiltError(fromEsm),
    cjsBuiltSeenByEsm: esm.isBuiltError(fromCjs),
    cjsPublishesEsmError: cjs.toClientError(fromEsm).code,
    esmPublishesCjsError: esm.toClientError(fromCjs).code,
    httpCjsOnEsm: cjsHttp.toHttpResponse(fromEsm, { status: 500 }).body.identity.code,
    resultEsmSeenByCjsClient: cjs.toClientError(esmResult.fail(def)[1]).code,
    resultCjsSeenByEsmClient: esm.toClientError(cjsResult.fail(def)[1]).code,
  }
  process.stdout.write(JSON.stringify(out))
})
`,
      )
      const out = JSON.parse(run(join(dir, "cross.cjs"))) as Record<string, unknown>
      expect(out).toEqual({
        esmBuiltSeenByCjs: true,
        cjsBuiltSeenByEsm: true,
        cjsPublishesEsmError: "X.ONE",
        esmPublishesCjsError: "X.ONE",
        httpCjsOnEsm: "X.ONE",
        resultEsmSeenByCjsClient: "X.ONE",
        resultCjsSeenByEsmClient: "X.ONE",
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("@maverickcer/error-cap/node opens no file itself", () => {
  it("imports no file-system module, in source or in the build", () => {
    needDist()
    for (const file of ["src/node/index.ts", "dist/node.js", "dist/node.cjs"]) {
      // Source is judged as committed; the build is read where the tests run.
      const code = (file.startsWith("src/") ? readSource(file) : readFileSync(file, "utf8"))
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "")
      expect(code, file).not.toMatch(
        /node:fs|from ["']fs["']|require\(["']fs|readFile|createReadStream|openSync|\bopen\(/,
      )
    }
  })
  it("passes a path from a forged stack only to the caller's reader", async () => {
    const asked: string[] = []
    const error = normalizeError(
      Object.assign(new Error("x"), { stack: "Error: x\n    at f (/etc/passwd:1:1)" }),
      { diagnostics: "full" },
    )
    const same = await attachSourceSnippet(error, {
      read: (file) => {
        asked.push(file)
        return Promise.resolve(undefined)
      },
    })
    expect(asked.every((f) => typeof f === "string")).toBe(true)
    expect(same.diagnostics?.snippet).toBeUndefined()
  })
})

describe("report --check writes nothing", () => {
  const tree = (dir: string): string[] =>
    !existsSync(dir)
      ? []
      : readdirSync(dir, { recursive: true, encoding: "utf8" })
          .sort()
          .map((p) => {
            const full = join(dir, p)
            return statSync(full).isDirectory()
              ? `${p}/`
              : `${p}:${statSync(full).mtimeMs}:${readFileSync(full, "utf8")}`
          })
  it("leaves a missing, current and drifted output folder exactly as it was", async () => {
    const dir = tempDir("ec-check-")
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined)
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    try {
      const definitions = join(dir, "defs.mjs")
      writeFileSync(definitions, "export default []\n")
      const out = join(dir, "out")
      const args = ["report", "--definitions", definitions, "--out", out, "--name", "demo"]
      const before = tree(dir)
      expect(await runCli([...args, "--check"])).toBe(1)
      expect(tree(dir)).toEqual(before)
      expect(existsSync(out)).toBe(false)
      expect(await runCli([...args, "--write"])).toBe(0)
      writeFileSync(join(out, "ERRORS.md"), "edited\n")
      writeFileSync(join(out, "extra.md"), "stray\n")
      const drifted = tree(dir)
      expect(await runCli([...args, "--check"])).toBe(1)
      expect(tree(dir)).toEqual(drifted)
    } finally {
      log.mockRestore()
      vi.restoreAllMocks()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("every error-cap code has a fix, a docs link and a generated page", () => {
  const all: readonly ErrorDefinition[] = [
    ...Object.values(coreErrors),
    ...Object.values(stripeErrors),
    ...Object.values(networkErrors),
    ...Object.values(databaseErrors),
    VALIDATION_INVALID_INPUT,
  ]
  const plan = planErrorReport({
    package: "error-cap",
    sources: [...all],
    baseUrl: ERROR_DOCS_BASE,
  })
  const pages = new Set(plan.files.map((f) => f.path))
  it("covers a few dozen codes", () => {
    expect(all.length).toBeGreaterThan(30)
  })
  it.each(all.map((d) => [d.identity.code, d] as const))("%s", (code, definition) => {
    expect(
      typeof definition.developerFix === "string" && definition.developerFix.trim() !== "",
    ).toBe(true)
    expect(definition.docs).toBe(`${ERROR_DOCS_BASE}/${code}`)
    expect(pages.has(`errors/${code}.md`)).toBe(true)
  })
})
