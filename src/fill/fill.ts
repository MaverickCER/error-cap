/**
 * One token of message text: `{{` and `}}` (each a literal brace) or a `{name}` / `{$name}` placeholder. Scanned left to
 * right, so `{{name}}` is the literal text `{name}` and `{{{name}}}` is a brace around the value. A lone brace is text.
 */
export const TOKEN = /\{\{|\}\}|\{\$?([A-Za-z][A-Za-z0-9_]*)\}/g

/** The placeholder names in `text`, escapes left out, in order. */
export function placeholderNames(text: string): readonly string[] {
  const names: string[] = []
  for (const m of text.matchAll(TOKEN)) if (m[1] !== undefined) names.push(m[1])
  return names
}
// Control characters and line breaks, which would split a log line or a header.
// eslint-disable-next-line no-control-regex -- matching control characters is the point of this pattern
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g

/** `text` with each control character and line break replaced by a space. */
function stripControl(text: string): string {
  return text.replace(CONTROL, " ")
}

// Control characters, line separators and the controls that reorder text on screen.
const UNPUBLISHABLE = /[\p{Cc}\u2028-\u202e\u2066-\u2069]/gu

/** `text` with those characters removed. */
export function removeControl(text: string): string {
  return text.replace(UNPUBLISHABLE, "")
}

/** The text a value adds to a message: a string, a finite number or a boolean. Anything else has none. */
function textOf(value: unknown): string | undefined {
  if (typeof value === "string") return stripControl(value)
  if (Number.isFinite(value)) return String(value)
  if (typeof value === "boolean") return String(value)
  return undefined
}

/**
 * Fills the placeholders of `template` from `records`, the first record that holds a usable value winning. Callers pass
 * only records that are already redacted. One pass: a filled value is not expanded again. A placeholder with no usable
 * value becomes "...". `{{` and `}}` write a literal brace, so text that echoes input can carry braces.
 */
export function fillPlaceholders(
  template: string,
  ...records: readonly (Readonly<Record<string, unknown>> | undefined)[]
): string {
  return template.replace(TOKEN, (whole, name: string | undefined) => {
    if (name === undefined) return whole[0] as string
    for (const record of records) {
      if (record === undefined || !Object.prototype.hasOwnProperty.call(record, name)) continue
      const text = textOf(record[name])
      if (text !== undefined) return text
    }
    return "..."
  })
}
