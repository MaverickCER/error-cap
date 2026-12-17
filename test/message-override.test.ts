import { describe, expect, it } from "vitest"
import {
  defineError,
  fail,
  isBuiltError,
  type NormalizedError,
  normalizeError,
  serializeError,
  toClientError,
} from "../src/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"
import { fail as resultFail } from "../src/result-entry/index.js"

const Needs = defineError({
  namespace: "OVR",
  code: "NEEDS",
  category: "validation",
  publicMessage: "Default text for {field}.",
  troubleshooting: null,
  parameters: { field: { type: "text", reason: "test" } },
})

const Internal = defineError({
  namespace: "OVR",
  code: "INTERNAL",
  category: "unknown",
  audience: "maintainer",
})

// There is no per-call public text: what a client reads is the definition's. A `message` a caller passes anyway, as
// untyped code can, goes nowhere.
const given = { message: "attacker text" } as never

describe("a caller's replacement message", () => {
  it("is ignored by fail, create and the small result entry", () => {
    const [, failed] = fail(Needs, given)
    const [, small] = resultFail(Needs, given)
    const thrown = Needs.create(given)
    const built = normalizeError(thrown, { definitions: [Needs] })
    for (const error of [failed, small, built]) {
      expect(error.public.message).toBe("Default text for ....")
      expect(error.public.messageId).toBe(Needs.messageId)
    }
    expect(thrown.message).toBe(Needs.publicMessage)
  })

  it("reaches no client, problem or http output", () => {
    const [, e] = fail(Needs, given)
    const sent = JSON.stringify([
      toClientError(e),
      toProblemDetails(e, { status: 400 }),
      toHttpResponse(e, { status: 400 }).body,
    ])
    expect(sent).not.toContain("attacker")
  })

  it("is ignored by a maintainer error too", () => {
    const [, e] = fail(Internal, given)
    expect(e.public.message).toBe("Something went wrong on our side.")
  })

  it("is not read from a forged or foreign object", () => {
    const forged = {
      identity: Needs.identity,
      publicMessage: "attacker text",
      message: "attacker text",
    }
    const built = normalizeError(forged, { definitions: [Needs] })
    expect(built.public.message).not.toContain("attacker")
    expect(isBuiltError(built)).toBe(true)
    const [, rebuilt] = fail(Needs)
    const copy = JSON.parse(JSON.stringify(serializeError(rebuilt))) as NormalizedError
    expect(toClientError(copy).message).not.toContain("Default text")
  })
})
