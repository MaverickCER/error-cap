import { afterEach, describe, expect, it, vi } from "vitest"
import type { GitleaksRule } from "../src/gitleaks-rules/index.js"
import type { RedactionPolicyOptions } from "../src/redaction/index.js"
import { ignore, load } from "./redaction-exact-load.js"

const R = "[REDACTED]"

afterEach(() => {
  vi.doUnmock("../src/gitleaks-rules/index.js")
})

/** The module with `rules` in place of the converted gitleaks rules. */
async function withRules(rules: readonly unknown[]) {
  vi.doMock("../src/gitleaks-rules/index.js", () => ({ GITLEAKS_RULES: rules }))
  const m = await load()
  const read = (text: string, options?: RedactionPolicyOptions, authored = false): string => {
    const policy = m.createRedactionPolicy(options)
    // A walk that stops advancing fails at once instead of running until a time limit.
    const exec = RegExp.prototype.exec
    let calls = 0
    RegExp.prototype.exec = function (this: RegExp, input: string) {
      if (++calls > 50_000) throw new Error("the walk is not advancing")
      return exec.call(this, input)
    }
    try {
      const spans = m.findSecrets(text, policy, ignore, authored)
      return m.applySpans(text, spans, policy.replacement)
    } finally {
      RegExp.prototype.exec = exec
    }
  }
  return { m, read }
}

const rule = (part: Partial<GitleaksRule> & { names?: string; value?: string }) => ({
  id: "test",
  flags: "",
  keywords: ["zz"],
  ...part,
})

describe("a gitleaks rule", () => {
  const named = rule({ names: "zzname", value: "[a-z]{8}" })

  it.each(["=", " = ", ": ", ' := "'])("reads a name, %j and a value", async (gap) => {
    const { read } = await withRules([named])
    expect(read(`zzname${gap}qwertyui;`)).toBe(`zzname${gap}${R};`)
  })

  it("needs the value to end", async () => {
    const { read } = await withRules([named])
    expect(read("zzname = qwertyuiop7")).toBe("zzname = qwertyuiop7")
  })

  it("that reads names is left out of the application's own text", async () => {
    const { read } = await withRules([named, rule({ source: "zzbare[0-9]{6}" })])
    expect(read("zzname = qwertyui", {}, true)).toBe("zzname = qwertyui")
    expect(read("a zzbare123456 z", {}, true)).toBe(`a ${R} z`)
  })

  it("applies when any one of its keywords is present", async () => {
    const { read } = await withRules([rule({ keywords: ["absent", "zz"], source: "zz[0-9]{10}" })])
    expect(read("a zz0123456789 z")).toBe(`a ${R} z`)
  })

  it("reads text of 12 characters and more", async () => {
    const { read } = await withRules([rule({ source: "zz[0-9]+" })])
    expect(read("zz012345678")).toBe("zz012345678")
    expect(read("zz0123456789")).toBe(R)
  })

  it("adds nothing for an empty group", async () => {
    const { read } = await withRules([rule({ source: "zzkey=([0-9]*)" })])
    expect(read("a zzkey= nothing")).toBe("a zzkey= nothing")
  })

  it("hides a value whose entropy equals the least asked for", async () => {
    const { read } = await withRules([rule({ source: "zz=([ab]+)", entropy: 1 })])
    expect(read("a zz=abababab z")).toBe(`a zz=${R} z`)
    expect(read("a zz=aaaaaaab z")).toBe("a zz=aaaaaaab z")
  })

  it.each([
    ["a pattern", "zz[0-9]{10}"],
    ["one this runtime cannot compile", "("],
  ])("builds %s once", async (_name, source) => {
    let built = 0
    const counted = {
      ...rule({}),
      get source() {
        built++
        return source
      },
    }
    const { read } = await withRules([counted])
    read("zz text of some length")
    read("zz text of some length")
    expect(built).toBe(1)
  })
})

describe("text that is JSON", () => {
  it("is read as JSON after leading white space", async () => {
    const { read } = await withRules([])
    expect(read(` \n {"password": 7}`)).toBe(` \n {"password": ${R}}`)
  })

  it("replaces the value alone, not the colon or the spaces before it", async () => {
    const { read } = await withRules([])
    expect(read(`{"password" :  "a b", "n": [1, true, null]}`)).toBe(
      `{"password" :  ${R}, "n": [1, true, null]}`,
    )
  })

  it("hides only the matching part of a plain string", async () => {
    const { read } = await withRules([])
    const options = { patterns: [/^qq(?= tail)/] }
    expect(read(`{"n": "qq tail"}`, options)).toBe(`{"n": "${R} tail"}`)
    expect(read(`["x", "qq tail", 1]`, options)).toBe(`["x", "${R} tail", 1]`)
  })

  it("places the part of a plain string where it stands", async () => {
    const { read } = await withRules([])
    const options = { patterns: [/qq$/] }
    expect(read(`{"n": "a qq", "m": 1}`, options)).toBe(`{"n": "a ${R}", "m": 1}`)
  })

  it("replaces the whole inside of an escaped string that holds a secret", async () => {
    const { read } = await withRules([])
    const options = { patterns: [/^qq/] }
    expect(read(String.raw`{"n": "qq\ttail", "m": 1}`, options)).toBe(`{"n": "${R}", "m": 1}`)
  })

  it("keeps an escaped string that holds nothing", async () => {
    const { read } = await withRules([])
    const text = String.raw`{"n": "a\tb \"c\"", "m": ""}`
    expect(read(text)).toBe(text)
  })

  it("reads again only the strings that something could start in", async () => {
    const { m } = await withRules([])
    const base = m.createRedactionPolicy()
    const seen: string[] = []
    const policy = {
      ...base,
      findValues: (text: string) => {
        seen.push(text)
        return []
      },
    }
    const text = `{"plain": "word", "spaced": "a b", "equals": "a=b", "umlaut": "ü"}`
    m.findSecrets(text, policy, ignore)
    expect(seen).toEqual([text, "a b", "a=b", "ü"])
  })

  it("matches a path from the top of the document", async () => {
    const { read } = await withRules([])
    expect(read(`{"a": 1, "b": 2}`, { paths: ["a"] })).toBe(`{"a": ${R}, "b": 2}`)
    expect(read(`[5, 6]`, { paths: ["0"] })).toBe(`[${R}, 6]`)
  })

  it("gives a custom rule each object and list as read", async () => {
    const { read } = await withRules([])
    const seen: [string, unknown][] = []
    read(`{"o": {"k": "v", "n": 2}, "l": [3, {"z": false}]}`, {
      shouldRedact: ({ path, value }) => {
        seen.push([path.join("."), value])
        return false
      },
    })
    expect(JSON.parse(JSON.stringify(seen))).toEqual([
      ["o.k", "v"],
      ["o.n", 2],
      ["o", { k: "v", n: 2 }],
      ["l.0", 3],
      ["l.1.z", false],
      ["l.1", { z: false }],
      ["l", [3, { z: false }]],
    ])
  })

  it("replaces whole what is nested deeper than 32 levels", async () => {
    const { read } = await withRules([])
    const open = "[".repeat(32)
    const close = "]".repeat(32)
    const deep = `{"k": ["}]", 12, {"x": "["}], "e": []}`
    expect(read(`${open}${deep}${close}`)).toBe(`${open}${R}${close}`)
    expect(read(`${open}[1, [2]]${close}`)).toBe(`${open}${R}${close}`)
  })

  it("walks the 32nd level", async () => {
    const { read } = await withRules([])
    const open = "[".repeat(31)
    const close = "]".repeat(31)
    expect(read(`${open}{"password": 7, "n": 8}${close}`)).toBe(
      `${open}{"password": ${R}, "n": 8}${close}`,
    )
  })

  it("replaces text past the longest scan", async () => {
    const { m } = await withRules([])
    const text = "q ".repeat(m.MAX_SCAN_LENGTH / 2) + "tail"
    expect(m.findSecrets(text, m.createRedactionPolicy(), ignore)).toEqual([
      [m.MAX_SCAN_LENGTH, text.length],
    ])
  })
})

describe("the app's patterns on a number in a JSON text", () => {
  const options = { patterns: [/^\d{5}$/] }

  it.each([
    [`{"pin_code_hint": 0, "n": 12345}`, `{"pin_code_hint": ${R}, "n": ${R}}`],
    [`["x", 12345, 123456]`, `["x", ${R}, 123456]`],
    [`{"n": {"m": [-1, 98765]}}`, `{"n": {"m": [-1, ${R}]}}`],
  ])("an anchored pattern matches one by itself in %s", async (text, expected) => {
    const { read } = await withRules([])
    expect(read(text, options)).toBe(expected)
  })

  it("reads numbers only, not true, false or null", async () => {
    const { read } = await withRules([])
    const text = "[true, false, null]"
    expect(read(text, { patterns: [/^(true|false|null)$/] })).toBe(text)
  })

  it("does not walk a text that is a number alone", async () => {
    const { read } = await withRules([])
    expect(read("12345\n", options)).toBe("12345\n")
  })
})

describe("a gitleaks rule that cannot be compiled", () => {
  it("is passed over, also where the text reads like nothing at all", async () => {
    const { read } = await withRules([rule({ source: "(" })])
    expect(read("zz null undefined")).toBe("zz null undefined")
  })

  it("keeps a value with no entropy when the rule asks for none", async () => {
    const { read } = await withRules([rule({ source: "zz=(a+)" })])
    expect(read("a zz=aaaaaaaa z")).toBe(`a zz=${R} z`)
  })
})

describe("the walk of a JSON text", () => {
  it("does not read a quoted string as a number would be read", async () => {
    const { read } = await withRules([])
    const text = `{"n": "word"}`
    expect(read(text, { patterns: [/^"word"$/] })).toBe(text)
  })

  it("leaves a text that only looks like JSON to the other rules", async () => {
    const { read } = await withRules([])
    expect(read("{not json}")).toBe("{not json}")
  })

  it("asks about a value that is nested too deeply once, as a whole", async () => {
    const { read } = await withRules([])
    const open = "[".repeat(32)
    const close = "]".repeat(32)
    const seen: string[] = []
    read(`${open}{"a": [1, 2]}, 3${close}`, {
      shouldRedact: ({ path, value }) => {
        if (path.length === 32) seen.push(`${path.at(-1)}:${String(value)}`)
        return false
      },
    })
    expect(seen).toEqual(["0:undefined", "1:3"])
  })

  it("hides the group a rule names", async () => {
    const { read } = await withRules([rule({ source: "zz=(a+):(b+)", group: 2 })])
    expect(read("x zz=aaaa:bbbb y")).toBe(`x zz=aaaa:${R} y`)
  })
})
