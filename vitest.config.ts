import { defineConfig } from "vitest/config"
import { BaseSequencer, type TestSpecification } from "vitest/node"

// Files named `-first-` run before the others: small inputs, and waits that fail within a second. A mutation
// run stops at the first failure, so a broken wait or search fails there before another test sits on it.
class SentinelsFirst extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const sorted = await super.sort(files)
    const first = (file: TestSpecification): boolean => file.moduleId.includes("-first-")
    return [...sorted.filter(first), ...sorted.filter((file) => !first(file))]
  }
}

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    watch: false,
    sequence: { sequencer: SentinelsFirst },
    // One test or hook gets 60 s. The docs tests each build a TypeScript program, which is slow on a
    // busy machine, and a mutation run executes the whole suite under load. A test that needs more
    // than 60 s is hung, so it fails there instead of waiting out the mutation runner's own timeout.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // "json" is load-bearing: it writes coverage/coverage-final.json, the raw per-file data the
      // Crap check hands to crap4ts.
      reporter: ["text", "html", "lcov", "json", "json-summary"],
      // Starting floor; raise as coverage improves, never lower it.
      thresholds: { branches: 90, functions: 100, lines: 95, statements: 95 },
    },
  },
})
