import { beforeEach, expect, it, vi } from "vitest"

// The patterns are built when the module loads, so each test loads the module itself.
async function load() {
  return import("../src/fill/fill.js")
}

beforeEach(() => {
  vi.resetModules()
})

it("reads names that start with a letter, with or without a dollar sign", async () => {
  const { placeholderNames } = await load()
  expect(placeholderNames("{{x}} {a} {$Bc_9} {1a} {_a} {abc}")).toEqual(["a", "Bc_9", "abc"])
})

it("turns only control characters and line breaks in a value into spaces", async () => {
  const { fillPlaceholders } = await load()
  expect(fillPlaceholders("{a}", { a: "x\ny\u0085z w" })).toBe("x y z w")
})
