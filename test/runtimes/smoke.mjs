import { tryCatch, toClientError, stringifyError } from "../../dist/index.js"
const [, e] = await tryCatch(async () => {
  throw new Error("x jane@example.com 203.0.113.9")
})
const c = JSON.stringify(toClientError(e))
const s = stringifyError(e, { diagnostics: true })
const [, t] = await tryCatch(new Promise(() => {}), { timeoutMs: 20 })
const ok =
  e.identity.code === "CORE.UNKNOWN" &&
  !s.includes("jane@") &&
  !c.includes("x ") &&
  t.identity.code === "CORE.TIMEOUT"
console.log(
  typeof Bun !== "undefined" ? "bun" : typeof Deno !== "undefined" ? "deno" : "node",
  ok ? "OK" : "FAIL",
  t.identity.code,
)
