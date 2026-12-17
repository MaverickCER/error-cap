import { vi } from "vitest"
import type { RedactionPolicy, RedactionPolicyOptions } from "../src/redaction/index.js"

/**
 * Evaluates the module again inside the running test, so that a change to any module-level list or pattern is
 * seen by the test that runs it.
 */
export async function load() {
  vi.resetModules()
  return import("../src/redaction/index.js")
}

export const ignore = (): void => undefined

/** The redacted form of `text` under a policy built from `options`. */
export async function redact(text: string, options?: RedactionPolicyOptions): Promise<string> {
  const m = await load()
  return m.redactString(text, m.createRedactionPolicy(options), ignore)
}

/** Like `redact`, for text the application wrote itself. */
export async function redactAuthored(text: string): Promise<string> {
  const m = await load()
  const policy: RedactionPolicy = m.createRedactionPolicy()
  return m.applySpans(text, m.findSecrets(text, policy, ignore, true), policy.replacement)
}

/** Built at run time, so no secret scanner sees a token in the test files. */
export const body = (length: number): string => "Ab3".repeat(length).slice(0, length)
export const upper = (length: number): string => "Q7XK".repeat(length).slice(0, length)
