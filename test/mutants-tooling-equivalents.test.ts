import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { coreErrors, defineError, DefinitionRegistry } from "../src/definitions/index.js"
import { syncDocs, updateComment } from "../src/docs/index.js"
import { planErrorReport } from "../src/report-plan/index.js"
import { tempDir } from "./temp-dir.js"

interface Calls {
  /** The type text of every `getTypeArguments` call. */
  readonly expanded: string[]
  /** How often a symbol was asked for no node. */
  missingNodes: number
}

/**
 * A project whose installed `typescript` is the real compiler with two checker methods observed. `syncDocs` loads the
 * compiler from the project it reads, so this is the compiler it runs.
 */
function observedProject(source: string): { project: string; calls: () => Calls } {
  const dir = tempDir("ec-mutants-observed-")
  const real = createRequire(import.meta.url).resolve("typescript")
  mkdirSync(join(dir, "node_modules", "typescript"), { recursive: true })
  writeFileSync(
    join(dir, "node_modules", "typescript", "index.js"),
    `const { writeFileSync } = require("node:fs")
const real = require(${JSON.stringify(real)})
const calls = { expanded: [], missingNodes: 0 }
const save = () => writeFileSync(${JSON.stringify(join(dir, "calls.json"))}, JSON.stringify(calls))
module.exports = Object.assign({}, real, {
  createProgram(...args) {
    const program = real.createProgram(...args)
    const checker = program.getTypeChecker()
    const expand = checker.getTypeArguments
    const symbolAt = checker.getSymbolAtLocation
    checker.getTypeArguments = (type) => {
      calls.expanded.push(checker.typeToString(type))
      save()
      return expand(type)
    }
    checker.getSymbolAtLocation = (node) => {
      if (node === undefined) calls.missingNodes += 1
      save()
      return symbolAt(node)
    }
    return program
  },
})
`,
  )
  writeFileSync(join(dir, "source.ts"), source)
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true }, files: ["source.ts"] }),
  )
  return {
    project: join(dir, "tsconfig.json"),
    calls: () => JSON.parse(readFileSync(join(dir, "calls.json"), "utf8")) as Calls,
  }
}

const sync = (project: string) => syncDocs({ project, definitions: [], mode: "check" })

describe("what syncDocs asks the compiler", () => {
  it("reads a type met twice at the same depth once", () => {
    const { project, calls } = observedProject(`export interface Box<T> { value: T }
export function pair(): [Box<string>, Box<string>] {
  return [{ value: "" }, { value: "" }]
}
`)
    expect(sync(project).functions).toBe(1)
    expect(calls().expanded.filter((text) => text === "Box<string>")).toHaveLength(1)
  })

  it("asks no symbol for an export that has no name", () => {
    const { project, calls } = observedProject(`export default function () {
  return 1
}
export const named = 1
`)
    expect(sync(project).functions).toBe(0)
    expect(calls().missingNodes).toBe(0)
  })
})

describe("a definition registered beside a core one", () => {
  const like = (over: object) =>
    defineError({
      namespace: "CORE",
      code: "UNKNOWN",
      category: "unknown",
      publicMessage: "Other.",
      troubleshooting: null,
      ...over,
    })

  it("is a duplicate unless it is owned by error-cap and the held one is core", () => {
    expect(() => new DefinitionRegistry([like({})])).toThrow(
      new TypeError("Duplicate definition CORE.UNKNOWN@1."),
    )
    const mine = like({ namespace: "MUTE", owner: "error-cap" })
    expect(() => new DefinitionRegistry([mine, mine])).toThrow(
      new TypeError("Duplicate definition MUTE.UNKNOWN@1."),
    )
    const copy = like({ owner: "error-cap" })
    const registry = new DefinitionRegistry([copy, coreErrors.UNKNOWN])
    expect(registry.find("CORE.UNKNOWN")).toBe(coreErrors.UNKNOWN)
  })

  it("refuses a parameter named __proto__", () => {
    expect(() => like({ parameters: { ["__proto__"]: { type: "boolean" } } })).toThrow(
      new TypeError('Invalid parameter name "__proto__".'),
    )
  })
})

describe("where a new @error line goes", () => {
  const error = defineError({
    namespace: "MUTE",
    code: "X",
    category: "unknown",
    publicMessage: "X.",
    troubleshooting: null,
  })
  const added = (comment: string): string =>
    updateComment(comment, ["MUTE.X"], () => error, false).text
  const line = " * @error MUTE.X - X. [error-cap: id=mute.x; level=error; next=none]"

  it("is before the closing marker when nothing follows the last parameter", () => {
    expect(added("/**\n * Does.\n */")).toBe(`/**\n * Does.\n${line}\n */`)
    expect(added("/**\n * @returns one\n */")).toBe(`/**\n * @returns one\n${line}\n */`)
    expect(added("/**\n * @returns one\n *\n * After.\n */")).toBe(
      `/**\n * @returns one\n${line}\n *\n * After.\n */`,
    )
  })
})

describe("what a plan always holds", () => {
  it("documents the CORE errors, in path order, even when a caller asks to omit them", () => {
    const input = { package: "p", sources: [], omitCore: true }
    const paths = planErrorReport(input).files.map((file) => file.path)
    expect(paths).toStrictEqual([
      "ERRORS.md",
      "errors.json",
      ...Object.values(coreErrors)
        .map((d) => `errors/${d.identity.code}.md`)
        .sort(),
      "problem-details.schema.json",
    ])
  })
})
