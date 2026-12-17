import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { readSource } from "./repo-source.js"

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? sources(path) : path.endsWith(".ts") ? [path] : []
  })
}

function stripped(file: string): string {
  return readSource(file)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "")
}

describe("architecture", () => {
  const all = sources("src")
  const files = all.filter((f) => !f.includes("/node/") && !f.includes("/docs/"))
  it("has no runtime dependencies", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as Record<string, unknown>
    expect(pkg["dependencies"]).toBeUndefined()
    // Only the optional, build-time docs tool may use TypeScript.
    expect(Object.keys((pkg["peerDependencies"] as object | undefined) ?? {})).toEqual([
      "typescript",
    ])
    expect(
      (pkg["peerDependenciesMeta"] as { typescript?: { optional?: boolean } }).typescript?.optional,
    ).toBe(true)
  })
  it("uses no ambient runtime globals, node imports or environment reads", () => {
    const banned =
      /\b(process|Buffer|window|document|navigator|localStorage|Deno|Bun)\b\.|\bfetch\(|\brequire\(|from "node:|\bTextEncoder\b|Math\.random|Date\.now|new Date\(\)|console\./
    for (const file of files) {
      const code = readSource(file)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "")
      expect(code, file).not.toMatch(banned)
    }
  })
  it("sends nothing anywhere: no network API, socket, beacon or network module in any source file", () => {
    const network =
      /\b(XMLHttpRequest|WebSocket|EventSource|WebTransport|RTCPeerConnection|sendBeacon)\b|\bfetch\s*\(|\bnew\s+(Request|Headers|Response)\s*\(|(?:from|import\s*\(|require\s*\()\s*["'](?:node:)?(?:dns|dns\/promises|net|http|https|http2|tls|dgram|child_process|worker_threads|cluster|inspector|undici)["']/
    for (const file of all) {
      expect(stripped(file), file).not.toMatch(network)
    }
  })
  it("reads no environment through any route", () => {
    const env =
      /\bglobalThis\s*[.[]\s*["']?(process|Deno|Bun|window|document|navigator|localStorage)\b|\bimport\.meta\.env\b|\b(Deno|Bun)\.env\b|\bprocess\s*\.\s*env\b|\bprocess\s*\[|\beval\s*\(|\bnew\s+Function\s*\(|\bFunction\s*\(\s*["']/
    for (const file of all) {
      expect(stripped(file), file).not.toMatch(env)
    }
  })
  it("loads no code at run time, except the report tool loading the app's own definitions module", () => {
    // src/docs/run.ts is the build-time report command: the app names the module that holds its definitions.
    const allowed = new Set(["src/docs/run.ts"])
    for (const file of all.filter((f) => !allowed.has(f))) {
      expect(stripped(file), file).not.toMatch(/\bimport\s*\(|\brequire\s*\(/)
    }
    expect(stripped("src/docs/run.ts").match(/\bimport\s*\(/g)).toHaveLength(1)
  })
  it("has no import-time side effects: top-level statements are declarations", () => {
    for (const file of files) {
      for (const line of readSource(file).split("\n")) {
        if (/^[A-Za-z_$][\w$.]*\(/.test(line)) throw new Error(`${file}: top-level call "${line}"`)
      }
    }
  })
  it("never uses any, non-null assertions or ts-ignore", () => {
    for (const file of files) {
      const code = readSource(file)
        .split("\n")
        .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
        .join("\n")
      expect(code, file).not.toMatch(/: any\b|<any>|as any\b|@ts-ignore|@ts-expect-error/)
      expect(code, file).not.toMatch(/\w!\.|\w!\)|\w!\]/)
    }
  })
})
