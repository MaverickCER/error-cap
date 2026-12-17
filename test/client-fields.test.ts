import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { defineError, normalizeError, toClientError } from "../src/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"

const DEFINITION = defineError({
  namespace: "APP",
  code: "FULL",
  category: "validation",
  publicMessage: "m {n}",
  parameters: { n: { type: "integer" } },
  troubleshooting: { text: "t", action: "fix-input" },
})
const error = normalizeError(
  DEFINITION.create({
    parameters: { n: 1 },
    fields: [{ path: ["a"], code: "required" }],
    retry: { retryable: true, retryAfterMs: 5 },
  }),
  { definitions: [DEFINITION], context: { correlationId: "c-1" }, groups: [] },
)

/** The field names PRIVACY.md lists on the line that starts with `label`. */
const listed = (label: string): string[] => {
  const line = readFileSync("PRIVACY.md", "utf8")
    .split("\n")
    .find((each) => each.startsWith(`- ${label}: `))
  return [...(line ?? "").slice(label.length + 4).matchAll(/`(\w+)`/g)].map((m) => m[1] as string)
}

describe("PRIVACY.md lists every field a client receives", () => {
  const body = toHttpResponse(error).body as unknown as Record<string, object>
  const problem = toProblemDetails(error, { typeBase: "https://e.example/", instance: "/a" })
  it.each([
    ["Client error", toClientError(error)],
    ["HTTP body", body],
    ["HTTP body public block", body["public"] as object],
    ["HTTP body identity", body["identity"] as object],
    ["Problem details", problem],
  ])("%s", (label, emitted) => {
    expect(listed(label).sort()).toEqual(Object.keys(emitted).sort())
  })
})
