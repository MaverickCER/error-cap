import { describe, expect, it, vi } from "vitest"
import {
  createStandardSchemaParser,
  VALIDATION_INVALID_INPUT,
} from "../src/standard-schema/index.js"
import { createValibotParser } from "../src/valibot/index.js"
import { asFunction, matches, parsed, parserContext } from "./adapters-support.js"

const valid = { kind: "validation", type: "min_value", message: "low" }

describe("valibot parser, exact output", () => {
  const parser = createValibotParser()

  it("declares the validation definition", () => {
    expect(parser.produces).toStrictEqual([VALIDATION_INVALID_INPUT])
  })

  it("leaves out requirement and received when the issue has none", () => {
    expect(parsed(parser, { issues: [valid] })).toStrictEqual({
      definition: VALIDATION_INVALID_INPUT,
      fields: [{ path: [], code: "min_value" }],
      diagnostics: {
        source: "valibot",
        provider: "valibot",
        metadata: { issues: [{ path: [], type: "min_value" }] },
        thrownMetadata: {
          issues: [{ path: [], type: "min_value", kind: "validation", message: "low" }],
        },
      },
    })
  })

  it("publishes no requirement, and keeps a text received only with the thrown text", () => {
    const issues = [13, "abc", false].map((requirement) => ({
      ...valid,
      requirement,
      received: "12",
    }))
    expect(parsed(parser, { issues })).toMatchObject({
      fields: [13, "abc", false].map(() => ({ path: [], code: "min_value" })),
      diagnostics: {
        thrownMetadata: {
          issues: [{ received: "12" }, { received: "12" }, { received: "12" }],
        },
      },
    })
    expect(JSON.stringify((parsed(parser, { issues }) as { fields: unknown }).fields)).not.toMatch(
      /13|abc|12/,
    )
  })

  it("drops a requirement or received of another type", () => {
    const issue = { ...valid, requirement: { min: 1 }, received: 12 }
    expect(parsed(parser, { issues: [issue] })).toStrictEqual(parsed(parser, { issues: [valid] }))
  })

  it("reads path keys from text, numbers and objects, and nothing else", () => {
    const path = ["a", 2, { key: "b" }, asFunction({ key: "no" }), true, null]
    expect(parsed(parser, { issues: [{ ...valid, path }] })).toMatchObject({
      fields: [{ path: ["a", 2, "b"] }],
    })
  })

  it("rejects the whole list when one issue is not in Valibot's shape", () => {
    const bad = [
      null,
      7,
      asFunction(valid),
      { ...valid, kind: 1 },
      { ...valid, kind: "other" },
      { ...valid, type: ["min_value"] },
      { ...valid, message: 1 },
    ]
    for (const [index, item] of bad.entries()) {
      const input = { issues: [valid, item] }
      expect([index, matches(parser, input)]).toStrictEqual([index, false])
      expect([index, parsed(parser, input)]).toStrictEqual([index, undefined])
    }
  })

  it("does not match when the read budget leaves no issue to read", () => {
    const context = parserContext({ maxInspectedProperties: 1 })
    expect(parser.match({ issues: [valid] }, context)).toBe(false)
  })
})

describe("standard schema parser, exact output", () => {
  const parser = createStandardSchemaParser()

  it("declares the validation definition", () => {
    expect(parser.produces).toStrictEqual([VALIDATION_INVALID_INPUT])
  })

  it("sends paths alone and keeps messages in diagnostics", () => {
    expect(parsed(parser, { issues: [{ message: "Required", path: ["email"] }] })).toStrictEqual({
      definition: VALIDATION_INVALID_INPUT,
      fields: [{ path: ["email"], code: "invalid" }],
      diagnostics: {
        source: "standard-schema",
        metadata: { issues: [{ path: ["email"], code: "invalid" }] },
        thrownMetadata: { issues: [{ path: ["email"], message: "Required" }] },
      },
    })
  })

  it("reads symbol, text, number and object segments, and no function", () => {
    const path = [Symbol("s"), "a", 1, { key: "b" }, asFunction({ key: "no" }), null]
    expect(parsed(parser, { issues: [{ message: "m", path }] })).toMatchObject({
      fields: [{ path: ["Symbol(s)", "a", 1, "b"] }],
    })
  })

  it("skips items that are not objects with a message", () => {
    const issues = [null, 7, asFunction({ message: "fn" }), { message: 1 }, { message: "kept" }]
    expect(parsed(parser, { issues })).toMatchObject({
      diagnostics: { thrownMetadata: { issues: [{ path: [], message: "kept" }] } },
    })
  })

  it("calls the problem code option as a method and keeps only a code it gives", () => {
    const problemCode = vi.fn(function (issue: { message: string }) {
      return issue.message === "bad" ? undefined : ("taken" as const)
    })
    const options = { problemCode }
    const own = createStandardSchemaParser(options)
    expect(parsed(own, { issues: [{ message: "ok" }, { message: "bad" }] })).toMatchObject({
      fields: [
        { path: [], code: "taken" },
        { path: [], code: "invalid" },
      ],
    })
    expect(problemCode.mock.contexts).toStrictEqual([options, options])
  })

  it("sends the code invalid when the problem code option throws", () => {
    const own = createStandardSchemaParser({
      problemCode: () => {
        throw new Error("no")
      },
    })
    expect(parsed(own, { issues: [{ message: "m" }] })).toMatchObject({
      fields: [{ path: [], code: "invalid" }],
    })
  })
})
