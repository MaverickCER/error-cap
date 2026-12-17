import { afterEach, describe, expect, it } from "vitest"
import { normalizeError, toLogProperties } from "../src/index.js"

// `name` is read up a thrown value's own prototype chain, which must stop before `Object.prototype`.
describe("an inherited Object.prototype.name", () => {
  afterEach(() => {
    delete (Object.prototype as Record<string, unknown>)["name"]
  })

  it.each(["authored", "full"] as const)(
    "does not reach the log, diagnostics %s",
    (diagnostics) => {
      const thrown = { type: "card_error", message: "declined" }
      const read = (): unknown => {
        const properties = toLogProperties(normalizeError(thrown, { diagnostics }))
        return JSON.parse(
          JSON.stringify(properties, (key, value) =>
            key === "id" || key === "timestamp" ? 0 : value,
          ),
        )
      }
      const clean = read()
      ;(Object.prototype as Record<string, unknown>)["name"] = "Forged_Name"
      const polluted = read()
      delete (Object.prototype as Record<string, unknown>)["name"]
      expect(JSON.stringify(polluted)).not.toContain("Forged_Name")
      expect(polluted).toEqual(clean)
    },
  )
})
