import { normalizeError } from "./full.js"
import { describe, expect, it } from "vitest"
import {
  createRedactionPolicy,
  defineError,
  extractSnippet,
  serializeError,
  stringifyError,
  toClientError,
  toLogProperties,
} from "../src/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"

const Probe = defineError({
  namespace: "APP",
  code: "PROBE",
  category: "unknown",
  publicMessage: "Probe failed.",
  troubleshooting: null,
})

const messageOf = (text: string) =>
  normalizeError(new Error(text), { diagnostics: "full" }).diagnostics?.message

const probed = (init: Parameters<typeof Probe.create>[0]) =>
  normalizeError(Probe.create(init), { definitions: [Probe] })

const detailOf = (value: string) =>
  probed({ details: { note: value } }).diagnostics?.metadata?.["note"]

const kindsOf = (error: ReturnType<typeof normalizeError>) => [
  ...new Set((error.truncated ?? []).map((record) => record.kind)),
]

/** Built at run time, so no secret scanner sees a token in this file. */
const body = (length: number) => "Ab3".repeat(length).slice(0, length)
const upper = (length: number) => "Q7XK".repeat(length).slice(0, length)

const PROVIDER_TOKENS: readonly (readonly [string, string])[] = [
  ["GitHub classic", `ghp_${body(36)}`],
  ["GitHub OAuth", `gho_${body(36)}`],
  ["GitHub app", `ghs_${body(36)}`],
  ["GitHub refresh", `ghr_${body(36)}`],
  ["GitHub fine-grained", `github_pat_${body(22)}_${body(59)}`],
  ["AWS access key id", `AKIA${upper(16)}`],
  ["AWS session key id", `ASIA${upper(16)}`],
  ["Google API key", `AIza${body(35)}`],
  ["Google OAuth token", `ya29.${body(40)}`],
  ["Google client secret", `GOCSPX-${body(28)}`],
  ["Slack bot", `${"xox"}b-1234567890-1234567890-${body(24)}`],
  ["Slack app", `xapp-1-${upper(11)}-1234567890-${body(32)}`],
  ["npm", `npm_${body(36)}`],
  ["GitLab personal", `glpat-${body(20)}`],
  ["GitLab deploy", `gldt-${body(20)}`],
  ["GitLab runner", `glrt-${body(20)}`],
  ["Stripe secret", `sk_live_${body(24)}`],
  ["Stripe restricted", `rk_test_${body(24)}`],
  ["Stripe webhook", `whsec_${body(32)}`],
  ["OpenAI project", `sk-proj-${body(48)}`],
  ["OpenAI service account", `sk-svcacct-${body(48)}`],
  ["OpenAI legacy", `sk-${body(48)}`],
  ["Anthropic", `sk-ant-api03-${body(60)}`],
]

describe("provider tokens", () => {
  it.each(PROVIDER_TOKENS)("hides a %s token and keeps the words around it", (_name, token) => {
    expect(messageOf(`upstream rejected ${token} today`)).toBe("upstream rejected [REDACTED] today")
  })

  it("hides a Slack webhook path and keeps the host", () => {
    const url = `https://${["hooks", "slack", "com"].join(".")}/services/T000/B000/${body(24)}`
    expect(messageOf(`post ${url} failed`)).toBe(
      "post https://hooks.slack.com/services/[REDACTED] failed",
    )
  })

  it("hides a token glued to an underscore or non-Latin text", () => {
    expect(messageOf(`key_ghp_${body(36)}`)).toBe("key_[REDACTED]")
    expect(messageOf(`鍵ghp_${body(36)}です`)).toBe("鍵[REDACTED]です")
  })

  it.each([
    "a risk-assessment-of-the-quarterly-numbers was late",
    "npm_package_config_registry is unset",
    "ghp_ is the prefix of a classic token",
  ])("leaves %j alone", (text) => {
    expect(messageOf(text)).toBe(text)
  })
})

describe("length alone hides nothing", () => {
  it.each([
    ["German compounds", "Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz"],
    ["Turkish", "Çekoslovakyalılaştıramadıklarımızdanmışsınız"],
    ["Japanese", "注文の処理に失敗しました。"],
    ["medical", "pneumonoultramicroscopicsilicovolcanoconiosis "],
    ["financial", "mark-to-market-collateralised-debt-obligation "],
    ["a URL", "https://example.com/search?q=aaaaaaaaaaaaaaaaaaaa"],
    ["minified JSON", '{"id":1,"ok":true},'],
    ["one unbroken run", "a"],
  ])("keeps the start of long %s", (_name, unit) => {
    const text = unit.repeat(Math.ceil(20_000 / unit.length))
    const error = normalizeError(new Error(text), { diagnostics: "full" })
    expect(error.diagnostics?.message).toBe(text.slice(0, 2000))
    expect(kindsOf(error)).toEqual(["string-length"])
  })

  it("applies the output limit after redaction", () => {
    const text = `ghp_${body(36)} ${"x".repeat(3000)}`
    expect(messageOf(text)).toBe(`[REDACTED] ${"x".repeat(2000 - 11)}`)
  })
})

describe("incomplete scan", () => {
  const huge = "word ".repeat(20_000)

  it("shows the start of a diagnostic and says the scan was incomplete", () => {
    const error = normalizeError(new Error(huge), { diagnostics: "full" })
    expect(error.diagnostics?.message).toBe(huge.slice(0, 2000))
    expect(kindsOf(error)).toEqual(["incomplete-scan", "string-length"])
  })

  it("shows only the read start of a value that was not read whole", () => {
    const error = probed({ details: { note: huge } })
    expect(error.diagnostics?.metadata?.["note"]).toBe(huge.slice(0, 2000))
    expect(kindsOf(error)).toEqual(["incomplete-scan", "string-length"])
  })

  it("shortens, and does not drop, a value that was read whole", () => {
    expect(detailOf("word ".repeat(1000))).toBe("word ".repeat(400))
  })

  it("never shows text next to the end of the scanned part", () => {
    // Redaction shrinks the text so much that the end of the scanned part comes into view.
    const key = `-----BEGIN PRIVATE KEY-----\n${"k".repeat(65_000)}\n-----END PRIVATE KEY-----`
    const out = messageOf(`before ${key} ${"tail ".repeat(400)}`)
    expect(out).toBe("before [REDACTED]")
  })

  it("replaces values once the pass has used its scan budget", () => {
    const errors = Array.from({ length: 50 }, () => new Error("word ".repeat(13_000)))
    const error = normalizeError(new AggregateError(errors, "many"), { diagnostics: "full" })
    const last = error.aggregate?.errors.at(-1)
    expect(last?.diagnostics?.message).toBe("[REDACTED]")
    expect((last?.truncated ?? []).map((record) => record.kind)).toContain("incomplete-scan")
  })

  it("keeps the incomplete record through serialization", () => {
    const sent = serializeError(normalizeError(new Error(huge), { diagnostics: "full" }), {
      diagnostics: true,
    })
    expect((sent.truncated ?? []).map((record) => record.kind)).toContain("incomplete-scan")
  })
})

describe("a planted secret reaches no output", () => {
  const secret = `ghp_${body(36)}`
  const cause = new Error(`inner ${secret}`)
  const thrown = new AggregateError([new Error(`child ${secret}`, { cause })], `outer ${secret}`, {
    cause,
  })
  const error = normalizeError(thrown, {
    context: { requestId: `req ${secret}`, operation: `op ${secret}` },
    diagnostics: "full",
  })
  const created = probed({ details: { note: `see ${secret}` }, parameters: { id: secret }, cause })

  it.each([
    ["the normalized error", (e: typeof error) => JSON.stringify(e)],
    ["toLogProperties", (e: typeof error) => JSON.stringify(toLogProperties(e))],
    ["stringifyError", (e: typeof error) => stringifyError(e)],
    [
      "stringifyError with diagnostics",
      (e: typeof error) => stringifyError(e, { diagnostics: true }),
    ],
    ["toClientError", (e: typeof error) => JSON.stringify(toClientError(e))],
    ["toProblemDetails", (e: typeof error) => JSON.stringify(toProblemDetails(e, { status: 500 }))],
    ["toHttpResponse", (e: typeof error) => JSON.stringify(toHttpResponse(e, { status: 500 }))],
  ])("through %s", (_name, output) => {
    expect(output(error)).not.toContain(secret)
    expect(output(created)).not.toContain(secret)
  })
})

describe("replacement by position", () => {
  it("replaces overlapping matches once", () => {
    const policy = createRedactionPolicy({ patterns: [/cust-\d+/, /\d+-eu/] })
    const error = normalizeError(new Error("id cust-42-eu end"), {
      diagnostics: "full",
      redaction: policy,
    })
    expect(error.diagnostics?.message).toBe("id [REDACTED] end")
  })

  it("ignores a custom pattern that matches nothing but an empty string", () => {
    const policy = createRedactionPolicy({ patterns: [/z*/] })
    const error = normalizeError(new Error("plain"), {
      diagnostics: "full",
      redaction: policy,
    })
    expect(error.diagnostics?.message).toBe("plain")
  })

  it("redacts the same places in a source snippet", () => {
    const source = `const a = "ghp_${body(36)}"; throw new Error(a)`
    const snippet = extractSnippet(source, 1, source.indexOf("throw") + 1)
    expect(snippet?.before).toBe('const a = "[REDACTED]"; ')
    expect(snippet?.at).toBe("t")
  })
})
