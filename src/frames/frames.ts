// Which lines of a stack are stack frames. A line of the thrown message must never pass as one, so when the message
// cannot be told apart from the frames, nothing is kept.

/** `at name (file:1:2)`, `at file:1:2`, and V8's forms with no position. */
const V8_FRAME = /^\s*at (?:.*:\d+:\d+\)?|.*\((?:<anonymous>|native|index \d+)\))$/
/**
 * `name@file:1:2`, the form of Firefox and Safari. The sticky flag holds the match to the start of the line, which
 * keeps the search from being tried again at every position.
 */
const GECKO_FRAME = /[^@]*@.*[\\/.].*:\d+:\d+$/y
/** A Safari or Firefox line with no position. */
const NATIVE_FRAME = /^(?:.*@)?\[native code\]$/
const MAX_LINES = 200
const MAX_LINE = 2000

/** The text after the message of a V8 header, "Name: message", or undefined when it is not found there. */
function afterHeader(stack: string, message: string): string | undefined {
  const at = stack.indexOf(message)
  const before = stack.slice(0, at)
  const rest = stack.slice(at + message.length)
  const header = (at === 0 || before.endsWith(": ")) && !before.includes("\n")
  // A message that is not there, or one with nothing after it, leaves no line that could be a frame.
  return header && rest.startsWith("\n") ? rest : undefined
}

/** The frames of a stack with no header, or undefined when any line is something else. */
function headerless(lines: readonly string[]): readonly string[] | undefined {
  const frames: string[] = []
  for (const line of lines) {
    if (line === "" || NATIVE_FRAME.test(line)) continue
    if (line.includes(": ") || line.search(GECKO_FRAME) !== 0) return undefined
    frames.push(line)
  }
  return frames
}

/** The frames that follow a V8 header. Without a message to cut, only a one-line header is accepted. */
function afterV8Header(stack: string, message: unknown): readonly string[] | undefined {
  if (typeof message !== "string") return undefined
  if (message !== "") return afterHeader(stack, message)?.split("\n", MAX_LINES)
  const [header, ...lines] = stack.split("\n", MAX_LINES)
  // "Name: text" says the stack was built while there was a message, so its later lines may be part of it.
  if (/: ./.test(String(header))) return undefined
  return lines.every((line) => line === "" || V8_FRAME.test(line)) ? lines : undefined
}

/**
 * The frame lines of `stack`, joined by line ends, or undefined when there are none that are surely frames. `message`
 * is the thrown value's message.
 */
export function keepFrames(stack: string, message: unknown): string | undefined {
  const lines = stack.split("\n", MAX_LINES).map((line) => line.slice(0, MAX_LINE))
  // A stack that starts with its message has a header, whatever that line looks like.
  const headed = typeof message === "string" && message !== "" && stack.startsWith(message)
  const frames =
    (headed ? undefined : headerless(lines)) ??
    afterV8Header(stack, message)
      ?.map((line) => line.slice(0, MAX_LINE))
      .filter((line) => V8_FRAME.test(line))
  return frames === undefined || frames.length === 0 ? undefined : frames.join("\n")
}
