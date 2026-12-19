import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { REPO } from "./repo-source.js"

const text = (file: string): string =>
  readFileSync(resolve(REPO, ".github/workflows", file), "utf8")
const contract = text("contract.yml")

/** The lines of the job `id` in a workflow, up to the next job. */
function job(workflow: string, id: string): string {
  const start = workflow.search(new RegExp(`^ {2}${id}:$`, "m"))
  expect(start, `job ${id} exists`).toBeGreaterThanOrEqual(0)
  const rest = workflow.slice(start + 1)
  const next = rest.search(/^ {2}[a-z][\w-]*:$/m)
  return next < 0 ? rest : rest.slice(0, next)
}

describe("the sharded mutation workflow", () => {
  it("lists as many slices in the matrix as MUTATION_SHARDS says", () => {
    const declared = /^ {2}MUTATION_SHARDS: "(\d+)"$/m.exec(contract)
    expect(declared).not.toBeNull()
    const list = /^ {8}shard: \[([\d, ]+)\]$/m.exec(job(contract, "mutation-shard"))
    expect(list).not.toBeNull()
    const slices = (list?.[1] ?? "").split(",").map((n) => Number(n.trim()))
    expect(slices).toEqual(Array.from({ length: Number(declared?.[1]) }, (_, i) => i + 1))
  })

  it("keeps the two required job ids and makes both wait for every slice", () => {
    expect(job(contract, "contract")).toMatch(/^ {4}needs: \[mutation-shard\]$/m)
    expect(job(contract, "required")).toMatch(/^ {4}needs: \[[^\]]*\bmutation-shard\b[^\]]*\]$/m)
  })

  it("fails the upload of the merged report when it is missing", () => {
    expect(contract).toMatch(/name: mutation-merged\n(?: {10}.*\n)*? {10}if-no-files-found: error/)
  })

  it("ends a failed or hung slice instead of passing or hanging", () => {
    const shard = job(contract, "mutation-shard")
    expect(shard).toMatch(/^ {6}fail-fast: false$/m)
    expect(shard).toMatch(/^ {4}timeout-minutes: \d+$/m)
    expect(shard).toMatch(/- name: Upload this slice's mutation report\n {8}if: always\(\)/)
    expect(shard).toMatch(
      /IPC_MUTATION_SHARD: \$\{\{ matrix\.shard \}\}\/\$\{\{ env\.MUTATION_SHARDS \}\}/,
    )
    expect(shard).toMatch(/strategy\.job-total/)
    const gate = job(contract, "contract")
    expect(gate).toMatch(/^ {4}if: always\(\)$/m)
    expect(gate).toMatch(/^ {4}timeout-minutes: \d+$/m)
    expect(gate).toMatch(
      /- name: Every mutation slice passed\n {8}if: needs\.mutation-shard\.result != 'success'[\s\S]*?exit 1/,
    )
  })

  it("judges the merged report with the whole contract", () => {
    const gate = job(contract, "contract")
    expect(gate).toMatch(/IPC_MUTATION_REPORT: reports\/merged\/mutation\.json/)
    expect(gate).toMatch(/--total "\$MUTATION_SHARDS"/)
    expect(gate).toMatch(/seq 1 "\$MUTATION_SHARDS"/)
    expect(gate).toMatch(/pattern: mutation-shard-\*/)
    expect(gate).not.toMatch(/run: npm run contract -- .*--scope/)
  })

  it("starts Pages only after a passed push run and reads only artifacts", () => {
    const pages = text("pages.yml")
    expect(pages).toMatch(
      /if: github\.event\.workflow_run\.conclusion == 'success' && github\.event\.workflow_run\.event == 'push'/,
    )
    expect(pages).toMatch(/^ {6}actions: read$/m)
    expect(pages).toMatch(/^permissions: \{\}$/m)
  })

  it("couples the artifact names the jobs hand to each other", () => {
    const shard = job(contract, "mutation-shard")
    const gate = job(contract, "contract")
    expect(shard).toMatch(/name: mutation-shard-\$\{\{ matrix\.shard \}\}/)
    expect(gate).toMatch(/pattern: mutation-shard-\*/)
    expect(gate).toMatch(/reports\/shards\/mutation-shard-\$i\/mutation\.json/)
    const merged = /name: (mutation-merged)\n/.exec(gate)?.[1]
    expect(merged).toBe("mutation-merged")
    expect(text("pages.yml")).toContain(`name: ${merged}`)
  })

  it("gives no job more than it needs and keeps no credentials in the checkout", () => {
    expect(contract).toMatch(/^permissions:\n {2}contents: read$/m)
    expect(job(contract, "mutation-shard")).toMatch(/permissions:\n {6}contents: read\n/)
    for (const checkout of contract.split("actions/checkout@").slice(1)) {
      expect(checkout.slice(0, 200)).toMatch(/persist-credentials: false/)
    }
    expect(job(contract, "mutation-shard")).toMatch(/ref: \$\{\{ github\.sha \}\}/)
    expect(job(contract, "contract")).toMatch(/ref: \$\{\{ github\.sha \}\}/)
  })

  it("pins the exact time limits and the one read grant of the contract job", () => {
    expect(job(contract, "mutation-shard")).toMatch(/^ {4}timeout-minutes: 300$/m)
    expect(job(contract, "contract")).toMatch(/^ {4}timeout-minutes: 120$/m)
    expect(job(contract, "contract")).toMatch(/^ {6}actions: read$/m)
    expect(contract).not.toMatch(
      /^\s+(?:actions|contents|pull-requests|security-events|id-token|pages): write$/m,
    )
  })

  it("builds the badge from the run that passed, with read-only access", () => {
    const pages = text("pages.yml")
    const badge = job(pages, "mutation-badge")
    expect(badge).toMatch(
      /ref: \$\{\{ github\.event\.workflow_run\.head_sha \}\}\n {10}persist-credentials: false/,
    )
    expect(badge).toMatch(/run-id: \$\{\{ github\.event\.workflow_run\.id \}\}/)
    expect(badge).toMatch(/^ {6}contents: read\n {6}(?:#.*\n {6})?actions: read$/m)
    expect(badge).not.toMatch(/: write$/m)
    expect(job(pages, "deploy")).toMatch(/content-artifact-name: pages-mutation-badge/)
  })

  it("never lets Pages mutate", () => {
    const pages = text("pages.yml")
    expect(pages).not.toMatch(/--checks Mutation|run-mutation\.mjs/)
    expect(pages).toMatch(/workflow_run:\n {4}workflows: \[Contract\]/)
  })
})
