import { createNormalizer, type ErrorParser, type ParserContext } from "../src/index.js"

/** The real parser context a normalizer hands to parsers, captured for direct parser calls. */
export function parserContext(limits: { maxInspectedProperties?: number } = {}): ParserContext {
  let context: ParserContext | undefined
  const spy: ErrorParser = {
    id: "spy",
    priority: 1,
    contract: 1 as const,
    match: (_input, ctx) => {
      context = ctx
      return false
    },
    parse: () => undefined,
  }
  createNormalizer({ parsers: [spy], limits }).normalize({})
  if (context === undefined) throw new Error("no context")
  return context
}

export const matches = (parser: ErrorParser, input: unknown): boolean =>
  parser.match(input, parserContext())

export const parsed = (parser: ErrorParser, input: unknown): unknown =>
  parser.parse(input, parserContext())

/** A function carrying the given members, which no parser may read as an object. */
export const asFunction = (members: object): unknown => Object.assign(() => undefined, members)
