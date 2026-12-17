import { readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { readSource } from "./repo-source.js"

// The package does no cryptography: no hash, MAC, cipher, signature, key or random value. A source file that
// starts to needs an entry here with the algorithm it uses.
const ALLOWED: Readonly<Record<string, string>> = {}
const CRYPTO =
  /\b(createHash|createHmac|createCipheriv|createSign|createVerify|generateKeyPair|subtle\.\w+|getRandomValues|randomUUID|randomBytes|Math\.random)\b|from "(node:)?crypto"/

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  )
const uses = (source: string): boolean => CRYPTO.test(source)

describe("cryptography policy", () => {
  it("finds a weak hash call", () => {
    expect(uses('createHash("sha1")')).toBe(true)
  })
  it("finds no cryptography in any shipped source file", () => {
    const found = files("src")
      .filter((file) => file.endsWith(".ts") && !file.endsWith("gitleaks-rules.generated.ts"))
      .filter((file) => uses(readSource(file)) && !(file in ALLOWED))
    expect(found).toEqual([])
  })
})
