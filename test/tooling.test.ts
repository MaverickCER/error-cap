import path from "node:path"
import { describe, expect, it } from "vitest"
import { defineErrors, planErrorReport as planFromRoot } from "../src/index.js"
import {
  compareReportPlan,
  defaultToolingMessages,
  parseReportArguments,
  planErrorReport,
  unsafeReportPaths,
} from "../src/tooling/index.js"
import { readSource, REPO } from "./repo-source.js"

const catalog = defineErrors({
  namespace: "TOOL",
  errors: {
    MISSING: { category: "not-found", publicMessage: "No such thing.", troubleshooting: null },
  },
})

describe("the tooling entry", () => {
  it("exports the same planner as the root", () => {
    expect(planErrorReport).toBe(planFromRoot)
  })

  it("imports nothing outside the pure modules, so it runs in a browser", () => {
    const text = readSource("src/tooling/index.ts")
    expect(text).not.toMatch(/from "node:/)
    expect(text).not.toMatch(/process\./)
  })
})

describe("parseReportArguments", () => {
  it("reads the flags of the report command", () => {
    expect(
      parseReportArguments([
        "report",
        "--definitions",
        "d.mjs",
        "--out",
        "o",
        "--write",
        "--name",
        "pkg",
        "--base-url",
        "https://x.test/e",
      ]),
    ).toEqual({
      ok: true,
      definitions: "d.mjs",
      out: "o",
      mode: "write",
      name: "pkg",
      baseUrl: "https://x.test/e",
    })
  })

  it("defaults the name and leaves the base address out", () => {
    expect(
      parseReportArguments(["report", "--definitions", "d.mjs", "--out", "o", "--check"]),
    ).toEqual({ ok: true, definitions: "d.mjs", out: "o", mode: "check", name: "package" })
  })

  it.each([
    [["report", "--out", "o", "--check"]],
    [["report", "--definitions", "d.mjs", "--check"]],
    [["report", "--definitions", "d.mjs", "--out", "o"]],
    [["report", "--definitions", "d.mjs", "--out", "o", "--check", "--write"]],
    [["report", "--definitions", "--out", "o", "--check"]],
  ])("refuses %j with the default message", (args) => {
    expect(parseReportArguments(args)).toEqual({
      ok: false,
      message: defaultToolingMessages.reportNeedsFlags,
    })
  })

  it("uses the caller's message when one is given", () => {
    expect(parseReportArguments(["report"], { reportNeedsFlags: "fehlt" })).toEqual({
      ok: false,
      message: "fehlt",
    })
  })
})

describe("compareReportPlan", () => {
  const plan = planErrorReport({ package: "tool", sources: [catalog] })

  it("finds nothing when every file matches", () => {
    const files = new Map(plan.files.map((f) => [f.path, f.text]))
    expect(compareReportPlan(plan, (p) => files.get(p))).toEqual([])
  })

  it("names a missing file and a changed file, in plan order", () => {
    const [first, second] = plan.files
    const read = (p: string): string | undefined =>
      p === first?.path
        ? undefined
        : p === second?.path
          ? "other"
          : plan.files.find((f) => f.path === p)?.text
    expect(compareReportPlan(plan, read)).toEqual([first?.path, second?.path])
  })

  it("treats a reader that throws as a missing file", () => {
    expect(
      compareReportPlan({ files: [{ path: "a.md", text: "x" }] }, () => {
        throw new Error("no")
      }),
    ).toEqual(["a.md"])
  })
})

describe("unsafeReportPaths", () => {
  it("accepts the paths the planner makes", () => {
    expect(unsafeReportPaths(planErrorReport({ package: "tool", sources: [catalog] }))).toEqual([])
  })

  it.each(["", "/etc/x", "a/../b", "../b", "a\\b", "C:/x", "a\u0000b", "./a"])(
    "refuses %j",
    (bad) => {
      expect(unsafeReportPaths({ files: [{ path: bad, text: "" }] })).toEqual([bad])
    },
  )
})

describe("@maverickcer/error-cap/tooling import graph", () => {
  it("reaches no Node module, process or environment read through its relative imports", () => {
    const seen = new Set<string>()
    const queue = [path.join(REPO, "src/tooling/index.ts")]
    while (queue.length > 0) {
      const file = queue.pop() as string
      if (seen.has(file)) continue
      seen.add(file)
      const text = readSource(file)
      expect(text, file).not.toMatch(/from\s+["'](node:|fs["']|path["'])/)
      expect(text, file).not.toMatch(/\bprocess\.|\bDeno\.env\b/)
      for (const match of text.matchAll(/from\s+["'](\.[^"']+)["']/g))
        queue.push(path.resolve(path.dirname(file), (match[1] as string).replace(/\.js$/, ".ts")))
    }
    expect(seen.size).toBeGreaterThan(1)
  })
})
