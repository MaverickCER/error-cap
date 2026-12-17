import { describe, expect, it } from "vitest"
import type { RedactionPolicyOptions } from "../src/redaction/index.js"
import { ignore, load, redact } from "./redaction-exact-load.js"

const SUBSTRING_WORDS =
  `password passwd passphrase secret token apikey accesskey authorization authheader
cookie credential privatekey sessionid sessiontoken cardnumber creditcard securitycode accountnumber
routingnumber iban connectionstring connectionuri databaseurl dburl bearer signingkey encryptionkey sensitive
email phone telephone mobilenumber address postcode postalcode zipcode birthdate dateofbirth passportnumber
nationalid taxid driverlicense ipaddress firstname lastname fullname givenname familyname surname cardholder
latitude longitude geolocation`.split(/\s+/)

const EXACT_WORDS =
  "pan cvv cvv2 cvc cvc2 pin ssn pwd dsn jwt session sid otp ip dob tel mobile lat lng lon".split(
    " ",
  )

const hidden = async (path: readonly string[], options?: RedactionPolicyOptions) => {
  const m = await load()
  return m.shouldRedactValue(m.createRedactionPolicy(options), path, "v", ignore)
}

describe("sensitive key names", () => {
  it.each(SUBSTRING_WORDS)("hides %s inside a longer name", async (word) => {
    expect(await hidden([`x_${word}_y`])).toBe(true)
  })

  it.each(EXACT_WORDS)("hides %s as a whole name only", async (word) => {
    expect(await hidden([word])).toBe(true)
    expect(await hidden([`zz${word}`])).toBe(false)
    expect(await hidden([`${word}zz`])).toBe(false)
  })

  it.each(["color", "zzz", "count", "name"])("keeps %s", async (key) => {
    expect(await hidden([key])).toBe(false)
  })

  it("ignores punctuation and case", async () => {
    expect(await hidden(["P.I-N"])).toBe(true)
    expect(await hidden(["Pass-Word"])).toBe(true)
  })

  it("reads only the last path segment", async () => {
    expect(await hidden(["password", "color"])).toBe(false)
  })

  it("never matches a name with no letters or digits", async () => {
    expect(await hidden(["__"], { keys: ["note"] })).toBe(false)
  })

  it("matches an extra key as a whole name", async () => {
    expect(await hidden(["Customer_Note"], { keys: ["customer-note"] })).toBe(true)
    expect(await hidden(["customerNotes"], { keys: ["customerNote"] })).toBe(false)
  })
})

describe("paths", () => {
  const options = { paths: ["a.b.c", "x.*.z"] }

  it.each([
    [["a", "b", "c"], true],
    [["x", "anything", "z"], true],
    [["a", "b", "d"], false],
    [["q", "b", "c"], false],
    [["a", "b"], false],
    [["a", "b", "c", "c"], false],
    [["x", "y", "w"], false],
  ])("case %#", async (path, expected) => {
    expect(await hidden(path, options)).toBe(expected)
  })
})

describe("shouldRedact", () => {
  it("gets an empty key for an empty path", async () => {
    const seen: string[] = []
    const result = await hidden([], {
      shouldRedact: ({ key }) => {
        seen.push(key)
        return false
      },
    })
    expect(result).toBe(false)
    expect(seen).toEqual([""])
  })
})

describe("createRedactionPolicy", () => {
  it("has no extra rules and the default replacement", async () => {
    const m = await load()
    const policy = m.createRedactionPolicy()
    expect([...policy.keys]).toEqual([])
    expect(policy.paths).toEqual([])
    expect(policy.patterns).toEqual([])
    expect(policy.shouldRedact).toBeUndefined()
    expect(policy.replacement).toBe("[REDACTED]")
  })

  it("accepts a replacement of 100 characters and no more", async () => {
    const m = await load()
    expect(m.createRedactionPolicy({ replacement: "r".repeat(100) }).replacement).toHaveLength(100)
    expect(() => m.createRedactionPolicy({ replacement: "r".repeat(101) })).toThrow(
      /^replacement must be a string of at most 100 characters\.$/,
    )
    expect(() => m.createRedactionPolicy({ replacement: 5 as unknown as string })).toThrow(
      /^replacement must be a string of at most 100 characters\.$/,
    )
  })

  it.each([5 as unknown as string, ""])("rejects the key %j", async (key) => {
    const m = await load()
    expect(() => m.createRedactionPolicy({ keys: [key] })).toThrow(
      /^keys must be non-empty strings\.$/,
    )
  })

  it.each([5 as unknown as string, ""])("rejects the path %j", async (path) => {
    const m = await load()
    expect(() => m.createRedactionPolicy({ paths: [path] })).toThrow(
      /^paths must be non-empty strings\.$/,
    )
  })

  it("rejects a pattern that is not a RegExp", async () => {
    const m = await load()
    expect(() => m.createRedactionPolicy({ patterns: ["a" as unknown as RegExp] })).toThrow(
      /^patterns must be RegExp instances\.$/,
    )
  })
})

describe("custom patterns", () => {
  it("reads the offset of a pattern with named groups", async () => {
    expect(await redact("id cust-42 end", { patterns: [/(?<id>cust-\d+)/] })).toBe(
      "id [REDACTED] end",
    )
  })

  it("reads the offset of a pattern with numbered groups", async () => {
    expect(await redact("id cust-42 end", { patterns: [/(cust)-(\d+)/] })).toBe("id [REDACTED] end")
  })

  it.each([
    [[/cde/, /abcdefghij/]],
    [[/abcdefghij/, /cde/]],
    [[/abcde/, /abcdefghij/]],
    [[/abcdefghij/, /abcde/]],
    [[/hij/, /cde/, /abcdefghij/]],
  ])("joins nested matches, order %#", async (patterns) => {
    expect(await redact("<abcdefghij>", { patterns })).toBe("<[REDACTED]>")
  })

  const failing = async (input: string) => {
    const m = await load()
    const pattern = /x/g
    Object.defineProperty(pattern, Symbol.replace, {
      value: () => {
        throw new Error("no")
      },
    })
    let failures = 0
    const spans = m.findSecrets(
      input,
      { ...m.createRedactionPolicy(), patterns: [pattern] },
      () => {
        failures++
      },
    )
    return { spans, failed: failures > 0 }
  }

  it("hides the whole text when a pattern throws", async () => {
    expect(await failing("some text")).toEqual({ spans: [[0, 9]], failed: true })
  })

  it("has nothing to hide in empty text when a pattern throws", async () => {
    expect(await failing("")).toEqual({ spans: [], failed: true })
  })
})

describe("applySpans", () => {
  const apply = async (spans: readonly (readonly [number, number])[], start = 0, end = 6) => {
    const m = await load()
    return m.applySpans("abcdef", spans, "#", start, end)
  }

  it("replaces inside the window and keeps the rest of it", async () => {
    expect(await apply([[1, 3]])).toBe("a#def")
    expect(await apply([[4, 6]])).toBe("abcd#")
    expect(await apply([], 1, 4)).toBe("bcd")
  })

  it("skips a span that ends where the window starts", async () => {
    expect(await apply([[0, 3]], 3)).toBe("def")
    expect(await apply([[0, 4]], 3)).toBe("#ef")
  })

  it("skips a span that starts where the window ends", async () => {
    expect(await apply([[3, 5]], 0, 3)).toBe("abc")
    expect(await apply([[2, 5]], 0, 3)).toBe("ab#")
  })

  it("returns nothing for a window that ends before it starts", async () => {
    expect(await apply([], 3, 1)).toBe("")
    expect(await apply([], 3, -1)).toBe("")
  })

  it("replaces each of two overlapping spans without repeating text", async () => {
    expect(
      await apply([
        [1, 4],
        [2, 5],
      ]),
    ).toBe("a##f")
  })
})
