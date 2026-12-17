import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { tempDir } from "./temp-dir.js"

const root = path.resolve(import.meta.dirname, "..")
const tsc = path.join(root, "node_modules", "typescript", "bin", "tsc")
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as {
  exports: Record<string, unknown>
}
const subpaths = Object.keys(pkg.exports)
  // The JSON entries are data, with no declarations to check.
  .filter((k) => !k.endsWith(".json"))
  .map((k) => (k === "." ? "@maverickcer/error-cap" : `@maverickcer/error-cap/${k.slice(2)}`))

let work = ""
let installed = ""

/** Every file under `dir`, as paths relative to it. */
function walk(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? walk(full, base) : [path.relative(base, full)]
  })
}

function project(name: string, type: "commonjs" | "module", compilerOptions: object): string {
  const dir = path.join(work, name)
  mkdirSync(path.join(dir, "node_modules"), { recursive: true })
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, type }))
  writeFileSync(
    path.join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        skipLibCheck: false,
        types: [],
        ...compilerOptions,
      },
      files: ["index.ts"],
    }),
  )
  const imports = subpaths.map((s, i) => `import * as m${i} from "${s}"`).join("\n")
  writeFileSync(
    path.join(dir, "index.ts"),
    `${imports}\nexport const all = [${subpaths.map((_, i) => `m${i}`).join(", ")}]\n`,
  )
  mkdirSync(path.join(dir, "node_modules", "@maverickcer"), { recursive: true })
  execFileSync("cp", ["-R", installed, path.join(dir, "node_modules", "@maverickcer", "error-cap")])
  return dir
}

function check(dir: string): string {
  try {
    execFileSync(process.execPath, [tsc, "-p", dir], { encoding: "utf8", stdio: "pipe" })
    return ""
  } catch (error) {
    const out = error as { stdout?: string; stderr?: string }
    return `${out.stdout ?? ""}${out.stderr ?? ""}`
  }
}

beforeAll(() => {
  work = tempDir("error-cap-packed-")
  const packDir = path.join(work, "pack")
  mkdirSync(packDir)
  const out = execFileSync(
    "npm",
    ["pack", "--ignore-scripts", "--json", "--pack-destination", packDir],
    {
      cwd: root,
      encoding: "utf8",
    },
  )
  const file = (JSON.parse(out) as { filename: string }[])[0]?.filename ?? ""
  installed = path.join(work, "installed")
  mkdirSync(installed)
  execFileSync("tar", ["-xzf", path.join(packDir, file), "-C", installed, "--strip-components=1"])
}, 600_000)

afterAll(() => {
  if (work !== "") rmSync(work, { recursive: true, force: true })
})

describe("the packed declarations", () => {
  it("point .d.cts files only at .d.cts files and .d.ts files only at .d.ts files", () => {
    const dist = path.join(installed, "dist")
    const specifier = /(?:from|import\()\s*["'](\.[^"']*)["']/g
    const wrong: string[] = []
    for (const file of walk(dist).filter((f) => /\.d\.c?ts$/.test(f))) {
      const cts = file.endsWith(".d.cts")
      const text = readFileSync(path.join(dist, file), "utf8")
      for (const m of text.matchAll(specifier)) {
        const target = m[1] ?? ""
        const ok = cts ? /\.cjs$/.test(target) : /\.js$/.test(target)
        if (!ok) wrong.push(`${file} -> ${target}`)
      }
    }
    expect(wrong).toEqual([])
  })

  const configs = [
    ["cjs-node16", "commonjs", { module: "node16", moduleResolution: "node16", target: "es2022" }],
    [
      "cjs-nodenext",
      "commonjs",
      { module: "nodenext", moduleResolution: "nodenext", target: "es2022" },
    ],
    [
      "cjs-bundler",
      "commonjs",
      { module: "esnext", moduleResolution: "bundler", target: "es2022" },
    ],
    ["esm-node16", "module", { module: "node16", moduleResolution: "node16", target: "es2022" }],
    [
      "esm-nodenext",
      "module",
      { module: "nodenext", moduleResolution: "nodenext", target: "es2022" },
    ],
    ["esm-bundler", "module", { module: "esnext", moduleResolution: "bundler", target: "es2022" }],
    // The old resolver ignores `exports`; `main`, `types` and `typesVersions` carry it.
    [
      "cjs-node10",
      "commonjs",
      {
        module: "commonjs",
        moduleResolution: "node10",
        target: "es2022",
        ignoreDeprecations: "6.0",
      },
    ],
  ] as const

  it.each(configs)("type-checks every entry cleanly for %s", (name, type, options) => {
    expect(check(project(name, type, options))).toBe("")
  })
})
