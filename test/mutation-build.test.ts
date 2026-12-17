import { pickParameters } from "../src/public-data/index.js"
import { describe, expect, it } from "vitest"
import {
  CORE_UNKNOWN,
  createRedactionPolicy,
  defineError,
  fail,
  guard,
  internalDefect,
  isBuiltError,
} from "../src/index.js"
import type { NormalizedError } from "../src/index.js"
import { buildError } from "../src/build-error/index.js"
import { Collector, newPass } from "../src/safe/index.js"
import { resolveLimits } from "../src/limits/index.js"
import { DEFAULT_REDACTION } from "../src/redaction/index.js"

const Base = defineError({
  namespace: "MUTB",
  code: "BASE",
  category: "unknown",
  publicMessage: "Base {name}.",
  troubleshooting: null,
  parameters: { name: { type: "text", reason: "test" }, other: { type: "text", reason: "test" } },
  developerMessage: "dev {name}",
  developerFix: "fix {name}",
  docs: "docs/base",
  groups: ["alpha"],
})

const Plain = defineError({
  namespace: "MUTB",
  code: "PLAIN",
  category: "unknown",
  publicMessage: "Plain.",
  troubleshooting: null,
})

const Deprecated = defineError({
  namespace: "MUTB",
  code: "OLD",
  category: "unknown",
  publicMessage: "Old.",
  troubleshooting: null,
  deprecated: { since: "0.1.0", replacedBy: "MUTB.PLAIN" },
  retry: { retryable: true, retryAfterMs: 5, reason: "slow" },
})

const thrown = (value: unknown) => {
  const [, error] = guard(() => {
    throw value
  }) as unknown as readonly [undefined, NormalizedError]
  return error
}

describe("thrown type names", () => {
  it.each([
    [null, "null"],
    [undefined, "undefined"],
    [5, "number"],
    ["text", "string"],
    [true, "boolean"],
    [{}, "object"],
    [{ message: "m" }, "Error"],
    [{ stack: "s" }, "Error"],
    [{ message: 1, stack: 2 }, "object"],
    [{ name: "bad name", message: "m" }, "Error"],
    [{ name: "bad name" }, "object"],
  ])("names %j as %s", (value, expected) => {
    expect(thrown(value).diagnostics?.thrownType).toBe(expected)
  })

  it("keeps an inherited name of the right shape, at most 64 characters", () => {
    const ok = "A".repeat(64)
    const tooLong = "A".repeat(65)
    expect(thrown(Object.create({ name: ok })).diagnostics?.thrownType).toBe(ok)
    expect(thrown(Object.create({ name: tooLong })).diagnostics?.thrownType).toBe("object")
    expect(thrown(Object.create({ name: "9bad" })).diagnostics?.thrownType).toBe("object")
  })
})

describe("thrown codes", () => {
  it("keeps a string or number code of the right shape", () => {
    expect(thrown({ code: "ECONNRESET" }).diagnostics?.originalCode).toBe("ECONNRESET")
    expect(thrown({ code: 404 }).diagnostics?.originalCode).toBe("404")
    expect(thrown({ code: "A.b:c_d-1" }).diagnostics?.originalCode).toBe("A.b:c_d-1")
  })

  it("drops a code of the wrong type, shape or length", () => {
    for (const code of ["", "has space", "x".repeat(65), true, {}, null, undefined, 1n]) {
      expect(thrown({ code }).diagnostics).not.toHaveProperty("originalCode")
    }
    expect(thrown({ code: "x".repeat(64) }).diagnostics?.originalCode).toBe("x".repeat(64))
    expect(thrown("code").diagnostics).not.toHaveProperty("originalCode")
    expect(thrown(null).diagnostics).not.toHaveProperty("originalCode")
  })

  it("survives a value whose descriptor read throws", () => {
    const hostile = new Proxy(
      {},
      {
        getOwnPropertyDescriptor(target, key) {
          if (key === "code") throw new Error("no")
          return Reflect.getOwnPropertyDescriptor(target, key)
        },
      },
    )
    const error = thrown(hostile)
    expect(error.diagnostics?.thrownType).toBe("object")
    expect(error.diagnostics).not.toHaveProperty("originalCode")
  })

  it("prefers the thrown code over the code the caller names", () => {
    const [, error] = guard(
      () => {
        throw { code: "FROM_THROWN" }
      },
      { definition: Plain },
    ) as unknown as readonly [undefined, NormalizedError]
    expect(error?.diagnostics?.originalCode).toBe("FROM_THROWN")
    const direct = buildError(Plain, {}, { originalCode: "REMOTE" })
    expect(direct.diagnostics?.originalCode).toBe("REMOTE")
    const both = buildError(Plain, {}, { thrown: { code: "OWN" }, originalCode: "REMOTE" })
    expect(both.diagnostics?.originalCode).toBe("OWN")
    const thrownNoCode = buildError(Plain, {}, { thrown: {}, originalCode: "REMOTE" })
    expect(thrownNoCode.diagnostics?.originalCode).toBe("REMOTE")
  })

  it("keeps a remote code only when it has the shape of one", () => {
    expect(buildError(Plain, {}, { originalCode: "ok-1" }).diagnostics?.originalCode).toBe("ok-1")
    for (const code of ["", "a b", "x".repeat(65)]) {
      expect(buildError(Plain, {}, { originalCode: code }).diagnostics).not.toHaveProperty(
        "originalCode",
      )
    }
    expect(buildError(Plain, {}, { originalCode: "x".repeat(64) }).diagnostics?.originalCode).toBe(
      "x".repeat(64),
    )
  })

  it("redacts the code under its own path", () => {
    const policy = createRedactionPolicy({ paths: [], patterns: [/SECRETCODE/] })
    const error = buildError(Plain, {}, { thrown: { code: "SECRETCODE" }, redaction: policy })
    expect(error.diagnostics?.originalCode).toBe("[REDACTED]")
    const remote = buildError(Plain, {}, { originalCode: "SECRETCODE", redaction: policy })
    expect(remote.diagnostics?.originalCode).toBe("[REDACTED]")
  })
})

describe("retry advice", () => {
  it("copies only the fields that are set", () => {
    const [, bare] = fail(Plain)
    expect(Object.keys(bare?.retry ?? {})).toEqual(["retryable"])
    const [, full] = fail(Deprecated)
    expect(full?.retry).toEqual({ retryable: true, retryAfterMs: 5, reason: "slow" })
    const [, withDelay] = fail(Plain, { retry: { retryable: true, retryAfterMs: 9 } })
    expect(Object.keys(withDelay?.retry ?? {})).toEqual(["retryable", "retryAfterMs"])
    const [, withReason] = fail(Plain, { retry: { retryable: false, reason: "r" } })
    expect(Object.keys(withReason?.retry ?? {})).toEqual(["retryable", "reason"])
  })

  it("never carries an extra field a caller put on the retry object", () => {
    const [, error] = fail(Plain, {
      retry: { retryable: true, extra: "x" } as never,
    })
    expect(Object.keys(error?.retry ?? {})).toEqual(["retryable"])
  })
})

describe("groups", () => {
  const eight = Array.from({ length: 8 }, (_, i) => `g${String.fromCharCode(97 + i)}`)
  const Grouped = defineError({
    namespace: "MUTB",
    code: "GROUPED",
    category: "unknown",
    publicMessage: "Grouped.",
    troubleshooting: null,
    groups: eight,
  })

  it("merges, removes repeats and keeps at most ten", () => {
    const [, error] = fail(Grouped, {}, { groups: ["gb", "x1", "x2", "x3", "x4"] })
    expect(error?.groups).toHaveLength(10)
    expect(error?.groups.slice(0, 8)).toEqual(eight)
    expect(error?.groups.slice(8)).toEqual(["x1", "x2"])
    const [, same] = fail(Grouped, {}, { groups: ["ga"] })
    expect(same?.groups).toEqual(eight)
  })

  it("accepts ten names and drops the options when there are eleven", () => {
    const ten = Array.from({ length: 10 }, (_, i) => `n${String.fromCharCode(97 + i)}`)
    const [, accepted] = fail(Plain, {}, { groups: ten })
    expect(accepted?.groups).toEqual(ten)
    const eleven = [...ten, "nk"]
    const [, dropped] = fail(Plain, {}, { groups: eleven })
    expect(dropped?.groups).toEqual([])
  })

  it("drops the options when one name is not a group, and keeps the occurrence", () => {
    const [, error] = fail(
      Base,
      { parameters: { name: "n" }, metadata: { a: 1 } },
      { groups: ["fine", "Not Valid"], context: { requestId: "r1" } },
    )
    expect(error?.groups).toEqual(["alpha"])
    expect(error?.context).toBeUndefined()
    expect(error?.public.parameters).toEqual({ name: "n" })
    expect(error?.diagnostics?.metadata).toEqual({ a: 1 })
  })

  it("drops the options when the context is not usable", () => {
    const [, error] = fail(Base, { metadata: { a: 1 } }, { context: { unknown: "x" } as never })
    expect(error?.context).toBeUndefined()
    expect(error?.diagnostics?.metadata).toEqual({ a: 1 })
    const [, good] = fail(Base, {}, { context: { requestId: "r1" } })
    expect(good?.context).toEqual({ requestId: "r1" })
  })
})

describe("what an error carries", () => {
  it("carries the deprecation of its definition, and nothing when there is none", () => {
    const [, old] = fail(Deprecated)
    expect(old?.deprecated).toEqual({ since: "0.1.0", replacedBy: "MUTB.PLAIN" })
    const [, fresh] = fail(Plain)
    expect(fresh).not.toHaveProperty("deprecated")
  })

  it("records what was cut, and nothing when nothing was", () => {
    const [, clean] = fail(Plain)
    expect(clean).not.toHaveProperty("truncated")
    const children = Array.from({ length: 5 }, () => fail(Plain)[1] as never)
    const [, cut] = fail(Plain, { aggregate: children }, { limits: { maxAggregateErrors: 2 } })
    expect(cut?.aggregate?.errors).toHaveLength(2)
    expect(cut?.truncated).toEqual([{ kind: "aggregate-count", where: "aggregate", omitted: 3 }])
    expect(Object.isFrozen(cut?.truncated)).toBe(true)
    const [, exact] = fail(
      Plain,
      { aggregate: children.slice(0, 2) },
      { limits: { maxAggregateErrors: 2 } },
    )
    expect(exact).not.toHaveProperty("truncated")
    const [, under] = fail(
      Plain,
      { aggregate: children.slice(0, 1) },
      { limits: { maxAggregateErrors: 2 } },
    )
    expect(under?.aggregate?.errors).toHaveLength(1)
    expect(under).not.toHaveProperty("truncated")
  })

  it("has no aggregate without a list, and no diagnostics when asked", () => {
    const [, error] = fail(Plain)
    expect(error).not.toHaveProperty("aggregate")
    const [, off] = fail(Base, { metadata: { a: 1 } }, { diagnostics: "off" })
    expect(off).not.toHaveProperty("diagnostics")
  })
})

describe("diagnostic metadata", () => {
  const Keyed = defineError({
    namespace: "MUTB",
    code: "KEYED",
    category: "unknown",
    publicMessage: "Keyed.",
    troubleshooting: null,
    diagnosticMetadataKeys: ["a"],
  })
  const NoKeys = defineError({
    namespace: "MUTB",
    code: "NOKEYS",
    category: "unknown",
    publicMessage: "No keys.",
    troubleshooting: null,
    diagnosticMetadataKeys: [],
  })

  it("keeps only the listed keys", () => {
    const [, error] = fail(Keyed, { metadata: { a: 1, b: 2 } })
    expect(error?.diagnostics?.metadata).toEqual({ a: 1 })
    const [, none] = fail(Keyed, { metadata: { b: 2 } })
    expect(none?.diagnostics).not.toHaveProperty("metadata")
    const [, empty] = fail(NoKeys, { metadata: { a: 1 } })
    expect(empty?.diagnostics).not.toHaveProperty("metadata")
  })

  it("keeps every key when the definition lists none, frozen, and nothing for an empty record", () => {
    const [, all] = fail(Plain, { metadata: { a: 1, b: 2 } })
    expect(all?.diagnostics?.metadata).toEqual({ a: 1, b: 2 })
    expect(Object.isFrozen(all?.diagnostics?.metadata)).toBe(true)
    const [, empty] = fail(Plain, { metadata: {} })
    expect(empty?.diagnostics).not.toHaveProperty("metadata")
    const [, absent] = fail(Plain)
    expect(absent?.diagnostics).not.toHaveProperty("metadata")
  })
})

describe("declared parameters", () => {
  const pass = () => newPass(resolveLimits(), DEFAULT_REDACTION)

  it("keeps only declared names, frozen, with a null prototype", () => {
    const picked = pickParameters(
      { name: "n", other: "2", extra: 3 },
      Base,
      pass(),
      new Collector(),
    )
    expect(picked).toEqual({ name: "n", other: "2" })
    expect(Object.isFrozen(picked)).toBe(true)
    expect(Object.getPrototypeOf(picked)).toBeNull()
  })

  it("gives nothing when no declared name has a value", () => {
    expect(pickParameters({ extra: 1 }, Base, pass(), new Collector())).toBeUndefined()
    expect(pickParameters({ name: undefined }, Base, pass(), new Collector())).toBeUndefined()
    expect(pickParameters({}, Base, pass(), new Collector())).toBeUndefined()
    expect(pickParameters("text", Base, pass(), new Collector())).toBeUndefined()
    expect(pickParameters([1], Base, pass(), new Collector())).toBeUndefined()
    const [, error] = fail(Base, { parameters: { extra: 1 } })
    expect(error?.public).not.toHaveProperty("parameters")
  })
})

describe("diagnostic text", () => {
  it("fills the developer message and fix, and prefers the fix of the call", () => {
    const [, error] = fail(Base, { parameters: { name: "N" } })
    expect(error?.diagnostics?.message).toBe("dev N")
    expect(error?.diagnostics?.fix).toBe("fix N")
    expect(error?.diagnostics?.docs).toBe("docs/base")
    const [, own] = fail(Base, { parameters: { name: "N" }, fix: "call {name}" })
    expect(own?.diagnostics?.fix).toBe("call N")
    const [, ignored] = fail(Base, { fix: 5 as never })
    expect(ignored?.diagnostics?.fix).toBe("fix ...")
    const [, none] = fail(Plain)
    expect(none?.diagnostics).not.toHaveProperty("message")
    expect(none?.diagnostics).not.toHaveProperty("fix")
    expect(none?.diagnostics).not.toHaveProperty("docs")
  })

  it("redacts and bounds each part under its own name", () => {
    const limits = { maxStringLength: 4 }
    const [, error] = fail(
      Base,
      { parameters: { name: "abcdefghij" }, fix: "longfixtext" },
      { limits },
    )
    const kinds = (error?.truncated ?? []).map((t) => `${t.kind}@${t.where}`)
    expect(kinds).toEqual(
      expect.arrayContaining([
        "string-length@diagnostics.message",
        "string-length@diagnostics.fix",
        "string-length@diagnostics.docs",
      ]),
    )
  })

  it("redacts details and metadata under the metadata path, and no declared parameter", () => {
    const redaction = createRedactionPolicy({
      paths: ["diagnostics.metadata.s1", "public.parameters.name", "diagnostics.metadata.s2"],
    })
    const [, error] = fail(
      Base,
      { details: { s1: "x", ok: "y" }, parameters: { name: "n" }, metadata: { s2: "z", ok: "w" } },
      { redaction },
    )
    expect(error?.public.parameters).toEqual({ name: "n" })
    expect(error?.diagnostics?.metadata).toEqual({ s1: "[REDACTED]", s2: "[REDACTED]", ok: "w" })
  })
})

describe("causes and children", () => {
  it("rebuilds a cause that is not built as a bare CORE.UNKNOWN with its type and code", () => {
    const [, error] = fail(Plain, {
      cause: Object.assign(new TypeError("secret"), { code: "E_X" }),
    })
    const cause = error?.causes[0]
    expect(isBuiltError(cause)).toBe(true)
    expect(cause?.identity.code).toBe("CORE.UNKNOWN")
    expect(cause?.diagnostics).toEqual({ thrownType: "TypeError", originalCode: "E_X" })
    expect(cause?.causes).toEqual([])
    expect(cause?.groups).toEqual(CORE_UNKNOWN.groups)
    expect(cause).not.toHaveProperty("aggregate")
  })

  it("keeps a built cause as it is, and gives a cause no diagnostics when they are off", () => {
    const [, built] = fail(Plain)
    const [, wrapped] = fail(Base, { cause: built })
    expect(wrapped?.causes[0]).toBe(built)
    const [, off] = fail(
      Plain,
      { cause: new Error("x"), aggregate: [new Error("y") as never] },
      {
        diagnostics: "off",
      },
    )
    expect(off?.causes[0]).not.toHaveProperty("diagnostics")
    expect(off?.aggregate?.errors[0]).not.toHaveProperty("diagnostics")
  })

  it("redacts the code of a cause", () => {
    const redaction = createRedactionPolicy({ patterns: [/HIDDEN/] })
    const [, error] = fail(Plain, { cause: { code: "HIDDEN" } }, { redaction })
    expect(error?.causes[0]?.diagnostics?.originalCode).toBe("[REDACTED]")
  })
})

describe("when the options cannot be used", () => {
  it("builds the error again without the options, keeping the occurrence", () => {
    const [, error] = fail(
      Base,
      { metadata: { a: 1 }, parameters: { name: "N" } },
      { groups: ["Bad Name"] },
    )
    expect(error?.identity.code).toBe("MUTB.BASE")
    expect(error?.public.message).toBe("Base N.")
    expect(error?.diagnostics?.metadata).toEqual({ a: 1 })
  })

  it("falls back to a bare CORE.UNKNOWN with no diagnostics when the occurrence cannot be read", () => {
    const init = Object.defineProperty({}, "metadata", {
      get() {
        throw new Error("hostile")
      },
    })
    const [, error] = fail(Base, init)
    expect(error?.identity.code).toBe("CORE.UNKNOWN")
    expect(error).not.toHaveProperty("diagnostics")
    const [, defect] = internalDefect(init)
    expect(isBuiltError(defect)).toBe(true)
  })
})
