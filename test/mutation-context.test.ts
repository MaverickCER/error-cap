import { describe, expect, it } from "vitest"
import { buildError } from "../src/build-error/index.js"
import { CORE_UNKNOWN } from "../src/definitions/index.js"

const stamp = (timestamp: string) =>
  buildError(CORE_UNKNOWN, {}, { context: { timestamp } }).context?.timestamp

describe("context timestamp", () => {
  it("accepts each ISO 8601 shape, with its exact digits", () => {
    for (const ok of [
      "2026-12-15",
      "2026-12-15T10:20:30Z",
      "2026-12-15T10:20:30.1Z",
      "2026-12-15T10:20:30.123456789Z",
      "2026-12-15T10:20Z",
      "2026-12-15T10:20:30-0230",
      "2026-12-15T10:20:30+02:30",
      "2026-12-15T10:20:30.5-05:00",
    ])
      expect(stamp(ok)).toBe(ok)
  })

  it("refuses a shape that is not one, so free text never gets through unredacted", () => {
    for (const bad of [
      "2026-12-1",
      "26-12-15",
      "2026-1-15",
      "2026-12-15T1:20",
      "2026-12-15T10:2",
      "2026-12-15T10:20:3",
      "2026-12-15T10:20:30.",
      "2026-12-15T10:20:30.1234567890",
      "2026-12-15T10:20:30+2",
      "2026-12-15T10:20:30+02:3",
      "2026-12-15T10:20:30*02",
      "2026-12-15T10:20:30 UTC",
      "2026-12-15 10:20",
      "abcd-ef-gh",
      "2026-12-15T10:20:30Zjunk",
      "junk2026-12-15",
      "2026-13-45",
      "yesterday",
    ])
      expect(stamp(bad)).toBeUndefined()
  })
})
