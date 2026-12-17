import { ownView, ownRead } from "../built/index.js"
import { GITLEAKS_RULES, type GitleaksRule } from "../gitleaks-rules/index.js"

/** Redaction policy. Custom rules only ever add protection; the baseline cannot be turned off. */
export interface RedactionPolicyOptions {
  /**
   * Extra sensitive key names, matched case-insensitively ignoring punctuation.
   * @defaultValue `[]`
   */
  readonly keys?: readonly string[]
  /**
   * Dotted paths such as `public.details.card.number`; `*` matches one segment.
   * @defaultValue `[]`
   */
  readonly paths?: readonly string[]
  /**
   * Extra patterns applied to every string. Matches are replaced. A pattern without the `g` flag gets it.
   * @defaultValue `[]`
   */
  readonly patterns?: readonly RegExp[]
  /**
   * Return true to redact the value. A throw redacts the value.
   * @defaultValue undefined, so only the baseline and your other rules apply.
   */
  readonly shouldRedact?: (info: {
    readonly path: readonly string[]
    readonly key: string
    readonly value: unknown
  }) => boolean
  /**
   * The app's own secrets, such as the values of its secret settings. Each is hidden wherever it stands, as written,
   * URL-encoded (also with `+` for a space) and, when it is 4 characters or more, in base64 and base64url.
   * Short or common values hide ordinary text too.
   * @defaultValue `[]`
   */
  readonly values?: readonly string[]
  /**
   * The text that replaces a redacted value. At most 100 characters, else `createRedactionPolicy` throws.
   * @defaultValue `"[REDACTED]"`
   */
  readonly replacement?: string
}

/** A validated, frozen redaction policy from `createRedactionPolicy`. Pass it to serialization and snippet functions. */
export interface RedactionPolicy {
  /** Extra sensitive key names, lower-cased with punctuation removed. */
  readonly keys: ReadonlySet<string>
  /** Extra dotted paths, each split into its segments. `*` matches one segment. */
  readonly paths: readonly (readonly string[])[]
  /** Extra patterns, each with the global flag set. */
  readonly patterns: readonly RegExp[]
  /** The custom decision callback, when one was given. */
  readonly shouldRedact: RedactionPolicyOptions["shouldRedact"]
  /** The text that replaces a redacted value. */
  readonly replacement: string
  /**
   * Where the policy's `values`, in any of their forms, stand in `text`. A function, so that serializing a policy
   * writes none of them out.
   */
  readonly findValues: (text: string) => readonly Span[]
}

// A key name is read as words: "accessToken", "access_token" and "access-token" are the words access and token.
// A word that names a secret or personal data hides the value; a compound that only mentions one ("tokenCount")
// does not. Words are matched whole, so "secretary", "design" and "tokenizer" are left readable.
const SECRET_WORDS: ReadonlySet<string> = new Set([
  "password",
  "passwords",
  "passwd",
  "passcodes",
  "mnemonic",
  "csrf",
  "xsrf",
  "signature",
  "totp",
  "sessid",
  "phpsessid",
  "jsessionid",
  "passport",
  "coordinates",
  "passphrase",
  "pwd",
  "secret",
  "secrets",
  "credential",
  "credentials",
  "cookie",
  "cookies",
  "authorization",
  "bearer",
  "jwt",
  "ssn",
  "cvv",
  "cvv2",
  "cvc",
  "cvc2",
  "dsn",
  "otp",
  "iban",
  "sensitive",
  // Personal data
  "email",
  "emails",
  "phone",
  "telephone",
  "address",
  "postcode",
  "surname",
  "ipaddress",
  "latitude",
  "longitude",
  "geolocation",
])
// Words that hide the value only when the whole name is that word.
const WHOLE_WORDS: ReadonlySet<string> = new Set([
  "pan",
  "pin",
  "ip",
  "session",
  "sid",
  "dob",
  "tel",
  "mobile",
  "lat",
  "lng",
  "lon",
  "auth",
  "tokens",
  "sess",
  "pass",
  "pw",
  "sig",
])
// Words that hide the value when they end the name ("clientIp", "userPin").
const LAST_WORDS: ReadonlySet<string> = new Set([
  "ip",
  "pin",
  "dob",
  "tel",
  "pan",
  "lat",
  "lng",
  "lon",
  "sid",
])
// Two or three words that together name a secret or personal data.
const WORD_GROUPS: ReadonlySet<string> = new Set([
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "authtoken",
  "passcode",
  "recoverycode",
  "backupcode",
  "mfacode",
  "seedphrase",
  "apikey",
  "privatekey",
  "accesskey",
  "accountkey",
  "signingkey",
  "encryptionkey",
  "sessionkey",
  "authkey",
  "sessionid",
  "sessiontoken",
  "sessioncookie",
  "sessionsecret",
  "cardnumber",
  "creditcard",
  "debitcard",
  "securitycode",
  "pincode",
  "accountnumber",
  "routingnumber",
  "connectionstring",
  "connectionuri",
  "databaseurl",
  "dburl",
  "authheader",
  "firstname",
  "lastname",
  "fullname",
  "givenname",
  "familyname",
  "birthdate",
  "dateofbirth",
  "postalcode",
  "zipcode",
  "nationalid",
  "taxid",
  "socialsecurity",
  "driverlicense",
  "driverlicence",
  "driverslicense",
  "passportnumber",
  "passportno",
  "passportid",
  "mobilenumber",
  "phonenumber",
  "cardholder",
  "sharedaccesskey",
])
// Words after "token", "email" or "session" that make the name a count, a kind or a time, not the value itself.
const BENIGN_AFTER: ReadonlySet<string> = new Set([
  "count",
  "type",
  "limit",
  "length",
  "size",
  "expiry",
  "expires",
  "expiration",
  "expired",
  "ttl",
  "kind",
  "usage",
  "budget",
  "endpoint",
  "url",
  "id",
  "max",
  "min",
  "verified",
  "confirmed",
  "sent",
  "template",
  "subject",
  "model",
  "brand",
  "duration",
  "timeout",
  "age",
  "lifetime",
  "refreshed",
  "created",
  "updated",
  "name",
  "format",
  "version",
])
// Words that hide the value unless a benign word follows.
const EDGE_WORDS: ReadonlySet<string> = new Set(["token", "email", "emails", "phone", "telephone"])
// Long names written in one lower-case run ("accesstoken", "xapikey") carry no word boundary to read.
const FUSED_PARTS: readonly string[] = [
  "password",
  "passwd",
  "passphrase",
  "apikey",
  "accesskey",
  "privatekey",
  "sessionid",
  "cardnumber",
  "creditcard",
  "accountnumber",
  "routingnumber",
  "connectionstring",
  "signingkey",
  "encryptionkey",
  "firstname",
  "lastname",
  "fullname",
  "givenname",
  "familyname",
  "birthdate",
  "dateofbirth",
  "postalcode",
  "zipcode",
  "nationalid",
  "taxid",
  "authorization",
  "credential",
  "emailaddress",
  "phonenumber",
  "mobilenumber",
]

/** The lower-case words of a key name: camelCase, snake_case, kebab-case, dotted and spaced names. */
function keyWords(key: string): string[] {
  const spaced = key.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
  return Array.from(spaced.toLowerCase().matchAll(/[a-z0-9]+/g), (found) => found[0])
}

/** True when the words at `at`, joined, name a secret or personal data as one of two or three words. */
function groupAt(words: readonly string[], at: number): boolean {
  const names = [words[at] as string, words.slice(at, at + 2).join("")]
  names.push(words.slice(at, at + 3).join(""))
  // "apiKeys" and "accessTokens" name the same things as their singulars.
  return names.some((name) => WORD_GROUPS.has(name) || WORD_GROUPS.has(name.replace(/s$/, "")))
}

function wordHides(words: readonly string[], at: number): boolean {
  const word = words[at] as string
  // At the end of a name the next word is absent, which is not a benign one.
  if (EDGE_WORDS.has(word)) return !BENIGN_AFTER.has(words[at + 1] as string)
  if (SECRET_WORDS.has(word)) return true
  if (word.length > 7) {
    if (FUSED_PARTS.some((part) => word.includes(part))) return true
    // "clientsecret", "accesstoken": a run that ends in a secret word, but not "secretary".
    return word.endsWith("secret") || word.endsWith("token")
  }
  return false
}

const ABOUT_WORDS: ReadonlySet<string> = new Set(
  "password passwd secret cookie cookies credential token passport".split(" "),
)
const ASKS: ReadonlySet<string> = new Set("has is can should requires require allow".split(" "))
const DESCRIBES: ReadonlySet<string> = new Set(
  (
    "policy enabled disabled required set length name names id version count rules strength field " +
    "label visible exists changed updated type limit expiry"
  ).split(" "),
)

/** True for a name such as "passwordPolicy" or "hasPassword": a fact about a secret, not the secret. */
function describesOnly(words: readonly string[]): boolean {
  if (!words.some((word) => ABOUT_WORDS.has(word)) || words.includes("session")) return false
  return ASKS.has(words[0] as string) || DESCRIBES.has(words[words.length - 1] as string)
}

function isSensitiveKey(key: string, policy: RedactionPolicy): boolean {
  // A caller's key is compared both ways: whole, and by its Latin letters when the name adds other text.
  const normalized = normalizeKey(key)
  if (policy.keys.has(foldKey(key)) || policy.keys.has(normalized)) return true
  const words = keyWords(key)
  // A name split by punctuation or case ("P.I-N", "Pass-Word") is also read as one word.
  if ([WHOLE_WORDS, SECRET_WORDS, WORD_GROUPS].some((set) => set.has(normalized))) return true
  if (describesOnly(words)) return false
  if (LAST_WORDS.has(words[words.length - 1] as string)) return true
  for (let at = 0; at < words.length; at++)
    if (wordHides(words, at) || groupAt(words, at)) return true
  return false
}

const DEFAULT_REPLACEMENT = "[REDACTED]"

/**
 * Builds a redaction policy. The baseline rules in `PRIVACY.md` always apply. Your rules only add protection.
 *
 * @param options - Extra keys, paths, patterns, your secret values, a decision callback and the replacement text.
 * @returns A frozen policy. Pass it as `redaction` to `serializeError` or as `policy` to `extractSnippet`.
 * @throws TypeError when `replacement` is not a string of at most 100 characters, a key, path or value is not a non-empty string, or a pattern is not a `RegExp`.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { createRedactionPolicy, serializeError, normalizeError } from "@maverickcer/error-cap"
 *
 * const redaction = createRedactionPolicy({ keys: ["customerNote"], replacement: "[HIDDEN]" })
 * const json = serializeError(normalizeError(new Error("boom")), { redaction })
 * ```
 * @defaultValue options `{}`, which gives the baseline policy.
 */
export function createRedactionPolicy(options: RedactionPolicyOptions = {}): RedactionPolicy {
  options = ownView(options)
  const replacement = options.replacement ?? DEFAULT_REPLACEMENT
  if (typeof replacement !== "string" || replacement.length > 100)
    throw new TypeError("replacement must be a string of at most 100 characters.")
  const keys = new Set<string>()
  for (const key of options.keys ?? []) {
    if (typeof key !== "string" || key === "")
      throw new TypeError("keys must be non-empty strings.")
    const custom = foldKey(key)
    if (custom === "") throw new TypeError("keys must contain a letter or a digit.")
    keys.add(custom)
  }
  const paths = (options.paths ?? []).map((path) => {
    if (typeof path !== "string" || path === "")
      throw new TypeError("paths must be non-empty strings.")
    return Object.freeze(path.split("."))
  })
  const patterns = (options.patterns ?? []).map((pattern) => {
    if (!(pattern instanceof RegExp)) throw new TypeError("patterns must be RegExp instances.")
    return new RegExp(
      pattern.source,
      // Without "y", which would match only at the start.
      `${pattern.flags.replace(/[gy]/g, "")}g`,
    )
  })
  const needles = new Set<string>()
  for (const value of options.values ?? []) {
    if (typeof value !== "string" || value === "")
      throw new TypeError("values must be non-empty strings.")
    for (const form of valueForms(value)) needles.add(form)
  }
  return Object.freeze({
    findValues: valueFinder([...needles]),
    keys,
    paths: Object.freeze(paths),
    patterns: Object.freeze(patterns),
    shouldRedact: options.shouldRedact,
    replacement,
  })
}

const BASE64_DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

/** `bytes`, one character for each byte, in base64 with padding. */
function toBase64(bytes: string): string {
  return bytes.replace(/.{1,3}/gs, (chunk) => {
    // A missing byte reads as `NaN`, which the bit operator takes as zero.
    const group = [0, 1, 2].reduce((bits, i) => (bits << 8) | chunk.charCodeAt(i), 0)
    return Array.from({ length: 4 }, (_, i) =>
      i <= chunk.length ? BASE64_DIGITS.charAt((group >> (18 - 6 * i)) & 63) : "=",
    ).join("")
  })
}

/** A secret as written, URL-encoded and in base64: every text that is matched for it. */
function valueForms(value: string): readonly string[] {
  // A lone surrogate has no URL or UTF-8 form.
  const sound = value.replace(/\p{Cs}/gu, "\ufffd")
  const encoded = encodeURIComponent(sound)
  const strict = encoded.replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  const forms = [value, encoded, strict, encodeURI(sound)]
  for (const url of [encoded, strict])
    forms.push(
      url.replace(/%20/g, "+"),
      url.replace(/%[0-9A-F]{2}/g, (escape) => escape.toLowerCase()),
    )
  if (value.length >= 4) {
    const bytes = encoded.replace(/%([0-9A-F]{2})/g, (_all, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
    const base64 = toBase64(bytes)
    const bare = base64.replace(/=+/, "")
    forms.push(base64, bare, bare.replace(/\+/g, "-").replace(/\//g, "_"))
  }
  return forms
}

function valueFinder(needles: readonly string[]): RedactionPolicy["findValues"] {
  return (text) => {
    const spans: Span[] = []
    for (const needle of needles) {
      // Occurrences that overlap are joined as they are found.
      let start = -1
      let end = -1
      let at = text.indexOf(needle)
      // Each occurrence starts in another character, so one pass for each character reaches them all.
      for (const character of text) {
        void character // only the count matters
        if (at === -1) break
        if (at > end) {
          if (start !== -1) spans.push([start, end])
          start = at
        }
        end = at + needle.length
        at = text.indexOf(needle, at + 1)
      }
      if (start !== -1) spans.push([start, end])
    }
    return spans
  }
}

export const DEFAULT_REDACTION: RedactionPolicy = createRedactionPolicy()

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "")
}

/** Like {@link normalizeKey}, but keeping the letters and digits of every script, for the caller's own key names. */
function foldKey(key: string): string {
  return key
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, "")
}

function pathMatches(policy: RedactionPolicy, path: readonly string[]): boolean {
  for (const rule of policy.paths) {
    if (rule.length !== path.length) continue
    if (rule.every((segment, i) => segment === "*" || segment === path[i])) return true
  }
  return false
}

/** True when a value at `path` must be replaced. `onFailure` is called when a custom rule throws. */
export function shouldRedactValue(
  policy: RedactionPolicy,
  path: readonly string[],
  value: unknown,
  onFailure: () => void,
): boolean {
  const key = path[path.length - 1] ?? ""
  if (isSensitiveKey(key, policy) || pathMatches(policy, path)) return true
  if (policy.shouldRedact === undefined) return false
  try {
    return policy.shouldRedact({ path, key, value }) === true
  } catch {
    onFailure()
    return true
  }
}

/** A stretch of the original text to replace, as `[start, end)` offsets. */
export type Span = readonly [start: number, end: number]

/** A provider format: its pattern, whether it needs a word start, and whether letters match in either case. */
type ProviderFormat = readonly [pattern: RegExp, wordStart: boolean, anyCase: boolean]

/**
 * Credentials that carry a prefix their issuer gives them, from the issuers' documentation, with looser lengths
 * so that a longer token is still found. A long distinctive prefix matches wherever it stands, also glued to
 * letters or digits before it; a short prefix needs a word start so ordinary words are left alone.
 */
const PROVIDER_FORMATS: readonly ProviderFormat[] = [
  // GitHub
  [/gh[pousr]_[A-Za-z0-9]{16,}/g, false, true],
  [/github_pat_\w{22,}/g, false, true],
  // AWS access key ids. A secret access key has no prefix and is only found next to its name.
  [/(?:A3T[A-Z0-9]|AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16,}/g, false, false],
  // Google
  [/AIza[\w-]{30,}/g, false, false],
  [/ya29\.[\w-]{20,}/g, false, false],
  [/GOCSPX-[\w-]{20,}/g, false, false],
  // Slack
  [/xox[abeoprs]-[\w-]{10,}/g, false, true],
  [/xapp-\d-[A-Za-z0-9-]{10,}/g, false, true],
  // npm, GitLab, Hugging Face, Shopify, DigitalOcean
  [/npm_[A-Za-z0-9]{20,}/g, false, true],
  [/(?:glpat|gldt|glrt)-[\w-]{16,}(?:\.\w+)*/g, false, true],
  [/hf_[A-Za-z0-9]{30,}/g, false, true],
  [/shp(?:at|ca|pa|ss)_[A-Fa-f0-9]{32}/g, false, true],
  [/do[por]_v1_[A-Fa-f0-9]{64}/g, false, true],
  // Stripe
  [/(?:sk|rk|pk)_(?:live|test|prod)_[A-Za-z0-9][A-Za-z0-9-]{7,}/g, false, true],
  // A key cut by a space or a line break: a short first part and a second part that holds a digit.
  [
    /(?:sk|rk)_(?:live|test|prod)_[A-Za-z0-9]{8,23}(?![A-Za-z0-9])[ \t]*\r?\n?[ \t]*(?=[A-Za-z]{0,40}\d)[A-Za-z0-9]{8,}/g,
    false,
    true,
  ],
  [/whsec_[A-Za-z0-9+/=]{16,}/g, false, true],
  // Twilio API keys
  [/SK[0-9a-f]{32,}/g, false, false],
  // Telegram bot tokens
  [/\d{8,10}:AA[\w-]{33,}/g, true, false],
  // OpenAI and Anthropic, and SendGrid: short prefixes
  [/sk-[\w-]{20,}/g, true, true],
  [/SG\.[\w-]{16,}\.[\w-]{16,}/g, true, false],
]

// A short prefix starts where a word starts, or right after a percent-encoded byte or an escaped line break.
const TOKEN_START = "(?:(?<![A-Za-z0-9])|(?<=%[0-9A-Fa-f]{2})|(?<=\\\\[nrt]))"
const PROVIDER_TOKENS: readonly RegExp[] = PROVIDER_FORMATS.map(
  ([pattern, wordStart, anyCase]) =>
    new RegExp((wordStart ? TOKEN_START : "") + pattern.source, anyCase ? "gi" : "g"),
)

// The user and password of a URL in text the application wrote: they end before the path, query or fragment.
const URL_CREDENTIALS = /(?<=\/\/)[^\s/?#@]+(?=@)/g

// A discord webhook carries its secret in the path.
const DISCORD_HOOK = /(discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/)\d+\/[\w-]+/gi
/** Matches whose first group is kept and whose remainder is replaced. */
const AFTER_PREFIX: readonly RegExp[] = [
  /\b((?:Bearer|Basic)\s+)[A-Za-z0-9\-._~+/]+=*/gi,
  /(hooks\.slack\.com\/(?:services|workflows|triggers)\/)[\w+/-]+/g,
  DISCORD_HOOK,
]

// A file URL with three slashes, which is passed over, or a run from "//" to white space.
const URL_RUN = /file:\/\/(?=\/)|\/\/\S*/g
// From the start of a run to its last "@".
const URL_USER = /\/\/\S+(?=@)/y

/**
 * The URL rule: in each run of text that starts at "//" and ends at white space, everything up to the last "@"
 * is replaced. Where a password ends is not looked for.
 */
function findUrlCredentials(input: string): Span[] {
  const spans: Span[] = []
  // A file URL with three slashes has no host and so no password; a scoped package in its path stays readable.
  for (const run of input.matchAll(URL_RUN)) {
    URL_USER.lastIndex = run.index
    const user = URL_USER.exec(input)?.[0]
    if (user !== undefined) spans.push([run.index + 2, run.index + user.length])
  }
  return spans
}

const PRIVATE_KEY =
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/gi
// Starts only where a run of address characters starts, so long text is not retried from every position.
const EMAIL =
  /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){0,7}\.\p{L}{1,63}(?![\p{L}\p{N}-])/gu
// A web token wrapped onto more than one line.
const WRAPPED_TOKEN = /(?<![\w-])eyJ[\w-]{6,}\.\s{1,4}[\w-]{6,}\.\s{0,4}[\w-]{6,}/g
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g
const IPV6 = /(?:(?<![\w:.])|(?<=[g-zG-Z_]:))[0-9a-f:]{2,39}(?![\w:])/gi
// Area 000, 666 and 900 to 999, group 00 and serial 0000 are never issued, so they are not read as a number.
const US_SSN = /\b(?!000|666|9\d\d)\d{3}[- .](?!00)\d{2}[- .](?!0000)\d{4}\b/g
// An address written around its "at": john (at) example.com, john [at] example.com.
const EMAIL_AT_WORD =
  /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}\s{0,3}[[({<]\s{0,2}at\s{0,2}[\])}>]\s{0,3}[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){1,8}/gi
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g
const PHONE = /(?<![\w.])\+\d[\d ().-]{7,18}\d\b/g
const CARD = /\b\d(?:[ ./_-]?\d){12,18}\b/g
/**
 * A run of digit groups. Between two groups stands a line break (a card number wraps), up to three spaces, or
 * one hyphen, dot, slash or underscore.
 */
const DIGIT_RUN = /\d+(?:(?:\n| {1,3}|[-./_])\d+)*/g

/**
 * Finds card numbers that stand beside other digits. `CARD` alone takes the longest stretch, and one that fails
 * the checksum hides nothing, so each run of groups is also tried from every group boundary. Printed cards have
 * at least four digits in every group but the last.
 */
function findCards(input: string, spans: Span[]): void {
  for (const run of input.matchAll(DIGIT_RUN)) cardsInRun(input, run.index, run[0], spans)
}

/** The cards found by trying each group of one run, which starts at `from`, as the first. */
function cardsInRun(input: string, from: number, run: string, spans: Span[]): void {
  const groups = Array.from(run.matchAll(/\d+/g))
  // `charAt` gives an empty string outside the text, which is no word character.
  const openStart = !/\w/.test(input.charAt(from - 1))
  const openEnd = !/\w/.test(input.charAt(from + run.length))
  for (const [i, first] of groups.entries()) {
    // A run glued to a word starts inside that word, so its first group does not start a card.
    if (i === 0 && !openStart) continue
    let digits = ""
    // No card has more than 19 digits, so no more than 19 groups are read from one start.
    for (const group of groups.slice(i, i + 19)) {
      digits += group[0]
      if (digits.length > 19) break
      if ((group !== groups[groups.length - 1] || openEnd) && luhnValid(digits))
        spans.push([from + first.index, from + group.index + group[0].length])
      if (group[0].length < 4) break
    }
  }
}

// The assignment between a service name and its value, as the gitleaks keyword rules read it.
const TEMPLATE_GAP =
  "(?:[ \\t\\w.-]{0,20})[\\s'\"]{0,3}(?:=|>|:{1,3}=|\\|\\||:|=>|\\?=|,)[\\x60'\"\\s=]{0,5}"
const TEMPLATE_END = "(?:[\\x60'\"\\s;]|\\\\[nr]|$)"
const COMPILED = new Map<GitleaksRule, RegExp | null>()

/** The pattern of a converted gitleaks rule, built on first use. Null for one this runtime cannot compile. */
function compiled(rule: GitleaksRule): RegExp | null {
  let pattern = COMPILED.get(rule)
  if (pattern === undefined) {
    try {
      const source =
        ownRead(rule, "names") === undefined
          ? (rule.source as string)
          : `(?:${rule.names})${TEMPLATE_GAP}(${rule.value as string})${TEMPLATE_END}`
      pattern = new RegExp(source, `${rule.flags}dg`)
    } catch {
      pattern = null
    }
    COMPILED.set(rule, pattern)
  }
  return pattern
}

/** Shannon entropy of `text`, in bits per character. */
function entropyOf(text: string): number {
  const counts = new Map<string, number>()
  for (const char of text) counts.set(char, (counts.get(char) ?? 0) + 1)
  let bits = 0
  const size = Array.from(text).length
  for (const count of counts.values()) bits -= (count / size) * Math.log2(count / size)
  return bits
}

/** The part of each match of the converted gitleaks rules that holds a secret. */
function findGitleaksSecrets(input: string, authored: boolean, spans: Span[]): void {
  if (input.length < 12) return
  const lower = input.toLowerCase()
  for (const rule of GITLEAKS_RULES) {
    // Keyword rules read "name = value", which developer-written text can hold as plain words.
    if (authored && ownRead(rule, "names") !== undefined) continue
    if (!rule.keywords.some((keyword) => lower.includes(keyword))) continue
    const pattern = compiled(rule)
    if (pattern === null) continue
    for (const match of input.matchAll(pattern)) {
      // Every pattern has the "d" flag. A rule without the group asked for hides its whole match.
      const indices = match.indices as RegExpIndicesArray
      const group = (ownRead(rule, "group") as number | undefined) ?? 1
      const [from, to] =
        (group < indices.length ? indices[group] : undefined) ?? (indices[0] as [number, number])
      // No entropy is below zero, so a rule that asks for none keeps every value.
      if (
        to <= from ||
        entropyOf(input.slice(from, to)) < ((ownRead(rule, "entropy") as number | undefined) ?? 0)
      )
        continue
      spans.push([from, to])
    }
  }
}

const TOKEN_RUN = /[A-Za-z0-9_.-]+/g

/**
 * Finds the JSON web tokens in one run of token characters: a part holding "eyJ", then two more parts. Walking
 * the parts once keeps this linear, where a single pattern would rescan a long run from every position.
 */
function findTokens(run: string, offset: number, spans: Span[]): void {
  const parts = run.split(".")
  let at = offset
  // The first part that no earlier token covers.
  let free = 0
  for (const [i, head] of parts.entries()) {
    const from = at
    at += head.length + 1
    // "EYJ" is the same text upper-cased, as a case-folding log pipeline writes it.
    const lower = head.indexOf("eyJ")
    const start = lower === -1 ? head.indexOf("EYJ") : lower
    if (i < free || start === -1 || head.length - start < 11 || parts[i + 2] === undefined) continue
    const second = String(parts[i + 1])
    // An encrypted token with a direct key has an empty second part and five parts in all.
    const size = second === "" && parts[i + 4] !== undefined ? 5 : 3
    if (size === 3 && second.length < 8) continue
    spans.push([from + start, from + parts.slice(i, i + size).join(".").length])
    free = i + size
  }
}

/** Sorted by position, with overlapping spans joined, so each place is replaced once. */
function joined(spans: Span[]): readonly Span[] {
  spans.sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  for (const [start, end] of spans) {
    const last = out[out.length - 1]
    if (last !== undefined && start < last[1]) last[1] = Math.max(last[1], end)
    else out.push([start, end])
  }
  return out
}

/** Adds what the app's own patterns match in `input`. A pattern that throws hides the whole of it. */
function patternSpans(
  input: string,
  policy: RedactionPolicy,
  onFailure: () => void,
  spans: Span[],
) {
  for (const pattern of policy.patterns) {
    try {
      pattern.lastIndex = 0
      // `replace` with a global pattern visits every match.
      input.replace(pattern, (...args: unknown[]) => {
        const match = String(args[0])
        // The offset is followed by the input, and then by the named groups when the pattern has any.
        const at = Number(args[args.length - (typeof args[args.length - 1] === "string" ? 2 : 3)])
        if (match !== "") spans.push([at, at + match.length])
        // The result of this `replace` is not used.
        return match
      })
    } catch {
      onFailure()
      if (input !== "") spans.push([0, input.length])
      return
    }
  }
}

/** One reading of `input` by every rule. */
function readSecrets(
  input: string,
  policy: RedactionPolicy,
  onFailure: () => void,
  authored: boolean,
): readonly Span[] {
  const spans: Span[] = []
  const add = (pattern: RegExp, accept?: (match: string, at: number) => boolean): void => {
    for (const match of input.matchAll(pattern)) {
      const text = match[0]
      // The first group of a built-in pattern is a prefix that stays readable.
      const kept = AFTER_PREFIX.includes(pattern) ? String(match[1]).length : 0
      const start = match.index + kept
      const end = match.index + text.length
      if (accept === undefined || accept(text, start)) spans.push([start, end])
    }
  }
  add(PRIVATE_KEY)
  // In text the application wrote, a URL's user information ends before the path, query or fragment.
  const credentials = !authored
    ? findUrlCredentials(input)
    : Array.from(input.matchAll(URL_CREDENTIALS), (m): Span => [m.index, m.index + m[0].length])
  for (const span of credentials) spans.push(span)
  // The "@" that ends a URL's user information starts its host, not an email address. After a "/", "?" or "#"
  // the "@" may be anything, so there an address is still looked for.
  const hosts = new Set<number>()
  for (const [from, to] of credentials) if (!/[/?#]/.test(input.slice(from, to))) hosts.add(to)
  // Developer text names the scheme ("send it as a Bearer token"): only a value with a digit is one there.
  // No prefix that is kept holds a digit the value could be mistaken for.
  for (const pattern of AFTER_PREFIX)
    add(pattern, authored ? (match) => /\d/.test(match) : undefined)
  for (const span of policy.findValues(input)) spans.push(span)
  if (input.includes("eyJ") || input.includes("EYJ"))
    for (const match of input.matchAll(TOKEN_RUN)) findTokens(match[0], match.index, spans)
  add(WRAPPED_TOKEN)
  for (const pattern of PROVIDER_TOKENS) add(pattern)
  findGitleaksSecrets(input, authored, spans)
  if (!authored) add(EMAIL, (match, at) => !hosts.has(at + match.indexOf("@")))
  add(IPV4)
  add(IPV6, isIpv6)
  add(US_SSN)
  add(EMAIL_AT_WORD)
  add(IBAN)
  add(PHONE)
  add(CARD, (match) => luhnValid(match.replace(/\D/g, "")))
  findCards(input, spans)
  patternSpans(input, policy, onFailure, spans)
  return joined(spans)
}

export const MAX_SCAN_LENGTH = 65_536

/** Levels of a JSON document that are walked; anything deeper is replaced whole. */
const MAX_JSON_DEPTH = 32

// A string, a bracket, or a number, true, false or null.
const JSON_TOKEN = /"(?:[^"\\]|\\.)*"|[[\]{}]|[^\s,:[\]{}"]+/g
// Separators, quotes, white space, "//", escapes, and anything outside printable ASCII.
const READS_AGAIN = /[=:"'`\s%&\\]|\/\/|[^ -~]/

/** True when `input` is a JSON object, array or string. */
function isJsonText(input: string): boolean {
  if (!/^\s*[[{"]/.test(input)) return false
  let parsed = false
  try {
    JSON.parse(input)
    parsed = true
  } catch {
    // Not JSON.
  }
  return parsed
}

/** An object or list of a JSON text that is being read. */
interface JsonLevel {
  readonly from: number
  readonly value: unknown[] | Record<string, unknown>
  /** In an object, the key whose value comes next. */
  key: string | undefined
}

/**
 * Walks a text already known to be JSON as structured data: the whole value of a sensitive key is replaced,
 * whatever its type, and every other string and number is read as text. The spans are stretches of `input`.
 */
function jsonSpans(input: string, policy: RedactionPolicy, onFailure: () => void): Span[] {
  const spans: Span[] = []
  const levels: JsonLevel[] = []
  // How many brackets are open inside a value nested too deeply to walk, and where that value starts.
  let hidden = 0
  let hiddenFrom = 0
  /** Adds what the app's patterns, which may be anchored, match in a value read by itself. */
  const own = (value: string, offset: number): void => {
    const found: Span[] = []
    patternSpans(value, policy, onFailure, found)
    for (const [from, to] of found) spans.push([offset + from, offset + to])
  }
  /** Reads one string or number, written at `start`, and returns its value. */
  const scalar = (source: string, start: number): unknown => {
    const value: unknown = JSON.parse(source)
    // The raw text is read by the known shapes and values. A string written plainly, with nothing a name, a URL
    // or an escape would start from, holds nothing more, and neither does a number; the app's patterns still
    // read each by itself.
    if (typeof value === "number") own(source, start)
    if (typeof value === "string") {
      const plain = value.length === source.length - 2
      if (plain && !READS_AGAIN.test(value)) {
        own(value, start + 1)
        return value
      }
      const found = findSecrets(value, policy, onFailure)
      // With no escape in it, each character of the value is one character of the source.
      if (plain) for (const [from, to] of found) spans.push([start + 1 + from, start + 1 + to])
      else if (found.length > 0) spans.push([start + 1, start + source.length - 1])
    }
    return value
  }
  /** The object or list being read, if any. No index before the start of the list is read. */
  const around = (): JsonLevel | undefined =>
    levels.length > 0 ? levels[levels.length - 1] : undefined
  /** Puts a value that has been read into the object or list around it. */
  const place = (value: unknown, from: number, to: number): void => {
    const level = around()
    if (level === undefined) return
    const path = levels.map((each) => each.key ?? String((each.value as unknown[]).length))
    if (shouldRedactValue(policy, path, value, onFailure)) spans.push([from, to])
    if (Array.isArray(level.value)) level.value.push(value)
    else level.value[level.key as string] = value
    level.key = undefined
  }
  for (const found of input.matchAll(JSON_TOKEN)) {
    const source = found[0]
    const start = found.index
    const end = start + source.length
    const opens = source === "{" || source === "["
    const closes = source === "}" || source === "]"
    if (hidden > 0 || (opens && levels.length >= MAX_JSON_DEPTH)) {
      // A value nested too deeply to walk is replaced whole.
      if (hidden === 0) hiddenFrom = start
      hidden += Number(opens) - Number(closes)
      if (hidden === 0) {
        spans.push([hiddenFrom, end])
        place(undefined, hiddenFrom, end)
      }
    } else if (opens) {
      const value = source === "[" ? [] : (Object.create(null) as Record<string, unknown>)
      levels.push({ from: start, value, key: undefined })
    } else if (closes) {
      const level = levels.pop() as JsonLevel
      place(level.value, level.from, end)
    } else {
      const value = scalar(source, start)
      const level = around()
      if (level !== undefined && !Array.isArray(level.value) && level.key === undefined)
        level.key = value as string
      else place(value, start, end)
    }
  }
  return spans
}

/**
 * Finds what must be hidden in free text: formats that are known by their own shape, the app's `values` and
 * `patterns`, and, in text that is JSON, the values under sensitive keys. A second reading, with what was found
 * blanked out, catches a value written straight after another with nothing between them. Text past
 * {@link MAX_SCAN_LENGTH} is replaced unread.
 */
export function findSecrets(
  input: string,
  policy: RedactionPolicy,
  onFailure: () => void,
  authored = false,
): readonly Span[] {
  const read = input.slice(0, MAX_SCAN_LENGTH)
  const spans = [...readTwice(read, policy, onFailure, authored)]
  if (!authored && isJsonText(read))
    for (const span of jsonSpans(read, policy, onFailure)) spans.push(span)
  if (input.length > MAX_SCAN_LENGTH) spans.push([MAX_SCAN_LENGTH, input.length])
  return joined(spans)
}

function readTwice(
  input: string,
  policy: RedactionPolicy,
  onFailure: () => void,
  authored: boolean,
): readonly Span[] {
  const first = readSecrets(input, policy, onFailure, authored)
  if (first.length === 0) return first
  // Same length, so offsets hold; a control character is neither a word character nor a space.
  const blanked = applySpans(input, first, policy.replacement, 0, input.length, (from, to) =>
    "\u0001".repeat(to - from),
  )
  const second = readSecrets(blanked, { ...policy, patterns: [] }, onFailure, authored)
  return joined([...first, ...second])
}

/** `input` up to the offset `end`, with every span that starts before `end` replaced. */
export function applySpans(
  input: string,
  spans: readonly Span[],
  replacement: string,
  start = 0,
  end = input.length,
  fill?: (from: number, to: number) => string,
): string {
  let out = ""
  let done = start
  for (const [from, to] of spans) {
    if (to <= done) continue
    if (from >= end) break
    // Empty when this span starts inside the one before it.
    out += input.slice(done, from)
    out += fill === undefined ? replacement : fill(from, to)
    done = to
  }
  // Never a negative `end`: `slice` would count it from the back.
  return out + input.slice(done, Math.max(done, end))
}

/**
 * Says whether `text` holds something the policy would replace: the same rules as redaction, without the result.
 *
 * @param text - The text to read. Text longer than 65,536 characters answers true, because it is not all read.
 * @param policy - The rules to apply.
 * @returns True when redaction would replace any part of `text`, or when a rule of yours threw.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. A false answer is not a promise that the text
 * holds no secret: redaction covers the kinds listed in `PRIVACY.md`.
 * @example
 * ```ts
 * import { containsSecret, createRedactionPolicy } from "@maverickcer/error-cap"
 *
 * const policy = createRedactionPolicy({ values: ["correct-horse-battery"] })
 * containsSecret("login failed for correct-horse-battery", policy) // true
 * ```
 * @defaultValue policy The baseline policy, with no custom rules.
 */
export function containsSecret(text: string, policy: RedactionPolicy = DEFAULT_REDACTION): boolean {
  return findSecrets(text, policy, () => undefined).length > 0
}

/** Redacts secrets that appear inside free text. Callers bound the input length first. */
export function redactString(
  input: string,
  policy: RedactionPolicy,
  onFailure: () => void,
): string {
  return applySpans(input, findSecrets(input, policy, onFailure), policy.replacement)
}

function luhnValid(digits: string): boolean {
  let sum = 0
  let double = false
  for (const digit of [...digits].reverse()) {
    const n = Number(digit) * (double ? 2 : 1)
    // The sum of the two digits of a doubled value.
    sum = sum + (n % 10) + Math.trunc(n / 10)
    double = !double
  }
  // No payment card number starts with 0, and a run of zeros passes the checksum.
  return digits.length >= 13 && digits[0] !== "0" && sum % 10 === 0
}

function isIpv6(text: string): boolean {
  const groups = text.split(":")
  if (groups.length > 8 + 2) return false
  const compressed = text.includes("::")
  if (!compressed && groups.length !== 8) return false
  if (text.split("::").length > 2 || text.includes(":::")) return false
  return groups.every((g) => g.length <= 4)
}
