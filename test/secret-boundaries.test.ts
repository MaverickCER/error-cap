import { describe, expect, it } from "vitest"
import { createRedactionPolicy } from "../src/index.js"
import { redactString, shouldRedactValue } from "../src/redaction/index.js"

const policy = createRedactionPolicy()
const redact = (text: string): string => redactString(text, policy, () => undefined)

describe("key names: what is hidden and what stays readable", () => {
  const hides = (key: string): boolean => shouldRedactValue(policy, [key], "v", () => undefined)
  it.each(
    (
      "apiKeys apiSecrets accessTokens refreshTokens idTokens pass pw passwd passcode pass_code recovery_codes " +
      "recoveryCode backupCodes backup_codes mnemonic seedPhrase csrf csrfToken xsrfToken xsrf signature sig " +
      "mfaCode otpCode totp totpSecret sessid PHPSESSID JSESSIONID connect.sid passport passportNumber " +
      "coordinates resetPasswordToken passwordResetUrl password passwords clientSecrets privateKeys cookies"
    ).split(" "),
  )("hides %s", (key) => {
    expect(hides(key)).toBe(true)
  })
  it.each(
    (
      "passwordPolicy hasPassword isPasswordSet passwordResetEnabled passwordRequired passwordLength " +
      "secretName secretId secretVersion cookiePolicy cookieEnabled tokenCount tokenType tokenizer secretary " +
      "design assign passenger compass bypass passed passing emailVerified statusCode errorCode countryCode " +
      "signal"
    ).split(" "),
  )("keeps %s readable", (key) => {
    expect(hides(key)).toBe(false)
  })
})

describe("sentences with no sensitive format stay readable", () => {
  it.each(["react@18.2.0 is installed", "Unexpected token: identifier", "password reset required"])(
    "leaves %j alone",
    (text) => {
      expect(redact(text)).toBe(text)
    },
  )
})
