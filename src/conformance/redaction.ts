import { ownView } from "../built/index.js"
import type { ConformanceCase } from "./index.js"

/** A text of the corpus, written whole or in pieces so that no scanner reads the file as holding a secret. */
export type CorpusText = string | readonly string[]

/** One input of `redaction-corpus.json`. */
export interface RedactionCorpusCase {
  /** Stable across releases and unique in the corpus. */
  readonly id: string
  /** The family of rules: "json", "url", "name", "shape", "value" or "view". */
  readonly rule: string
  /** The input. */
  readonly text: CorpusText
  /** Strings that must not be left after redaction. */
  readonly hidden?: readonly CorpusText[]
  /** The app's own secrets, for the policy's `values`. */
  readonly values?: readonly string[]
}

/** The shape of `@maverickcer/error-cap/redaction-corpus.json`. */
export interface RedactionCorpus {
  /** Inputs from which every `hidden` string must be gone. */
  readonly mustHide: readonly RedactionCorpusCase[]
  /** Inputs that must come out unchanged. */
  readonly mustKeep: readonly RedactionCorpusCase[]
}

/** The redaction under test: the text with its secrets replaced, given the app's own secrets. */
export type RedactionSubject = (text: string, values: readonly string[]) => string

const joined = (text: CorpusText): string => (typeof text === "string" ? text : text.join(""))

/**
 * The corpus as conformance cases, one for each input. Pick the families your redaction covers with `rules`.
 *
 * @param corpus - The parsed `redaction-corpus.json`.
 * @param rules - The families to check. All of them when left out.
 * @returns The frozen case list, for `runCases`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { redactionCases, runCases, type RedactionCorpus } from "@maverickcer/error-cap/conformance"
 *
 * declare const corpus: RedactionCorpus
 * declare const redact: (text: string, values: readonly string[]) => string
 * const report = await runCases(redactionCases(corpus, ["url", "name", "value"]), () => redact)
 * console.log(report.failures)
 * ```
 * @defaultValue rules Every family in the corpus.
 */
export function redactionCases(
  corpus: RedactionCorpus,
  rules?: readonly string[],
): readonly ConformanceCase<RedactionSubject>[] {
  const chosen = (list: readonly RedactionCorpusCase[]): readonly RedactionCorpusCase[] =>
    list.filter((one) => rules === undefined || rules.includes(one.rule))
  const hide = chosen(corpus.mustHide).map((one) => ({
    id: one.id,
    title: "Every listed secret is gone.",
    run: (redact: RedactionSubject) => {
      const out = redact(joined(one.text), ownView(one).values ?? [])
      if ((ownView(one).hidden ?? []).some((part) => out.includes(joined(part))))
        throw new Error("a secret is left")
    },
  }))
  const keep = chosen(corpus.mustKeep).map((one) => ({
    id: one.id,
    title: "Ordinary text is unchanged.",
    run: (redact: RedactionSubject) => {
      if (redact(joined(one.text), ownView(one).values ?? []) !== joined(one.text))
        throw new Error("ordinary text was changed")
    },
  }))
  return Object.freeze([...hide, ...keep].map((one) => Object.freeze(one)))
}
