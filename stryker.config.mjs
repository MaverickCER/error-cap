// @ts-check
/**
 * Stryker config for error-cap. Extends the shared baseline; the mutation-score threshold is owned
 * by the `Mutation` check (MUTATION_THRESHOLD in internal-package-contract), never set here.
 * @type {import('@stryker-mutator/api/core').PartialStrykerOptions}
 */
export default {
  packageManager: "npm",
  testRunner: "vitest",
  reporters: ["json", "clear-text", "progress"],
  coverageAnalysis: "perTest",
  // The first run is one worker over every test with instrumentation; the default five minutes is too short.
  dryRunTimeoutMinutes: 45,
  // A changed program runs the covering tests again, and starting them costs seconds on a busy machine, so
  // a run gets 30 s plus three times the time its tests took. A wait that never ends is killed by the
  // 3 s tests in test/mutation-timeouts-wait.test.ts, and a loop that never ends by the hit limit and the
  // volume tests in test/mutation-timeouts-hitlimit.test.ts, so a mutant that reaches this limit is a real hang.
  timeoutMS: 30_000,
  timeoutFactor: 3,
  ignoreStatic: true,
  disableTypeChecks: "{src,test}/**/*.{ts,tsx}",
  mutate: ["src/**/*.ts", "!src/**/*.d.ts"],
}
