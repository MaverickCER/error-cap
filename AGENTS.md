# AGENTS.md

Rules for AI coding agents working in `error-cap`. They are the same rules a human contributor follows;
[CONTRIBUTING.md](CONTRIBUTING.md) has the reasons.

## Before you change anything

- Run `npm ci`, then `npm run verify`. It type-checks, lints, checks formatting, builds and runs the
  tests with coverage. `npm run contract` runs the full standard and is what CI runs.
- Write the test first and watch it fail for the reason you expect; then write the code. A bug fix
  starts with a test that reproduces the bug.

## Never

- Add a `Co-Authored-By:` trailer to a commit. The commit-msg hook and the `Commits` check reject it.
- Skip a hook or a check (`--no-verify`, a disabled workflow, a lowered threshold). If a gate fails,
  fix the cause; if you think the gate is wrong, say so in the pull request and leave it in place.
- Edit generated files by hand: `docs/api-report/`, `docs/api/`, `dist/`. Change the source and
  re-run `npm run docs:api:report` or `npm run build`.
- Choose a version bump. Add a changeset (`npx changeset`) and leave the bump and the summary for the
  maintainer to set.
- Push to the default branch, tag a release, or publish. Releases are made by the release workflow
  after a human merges the release pull request.

## Conventions

- Commit messages are [Conventional Commits](https://www.conventionalcommits.org/), imperative and
  lowercase, with a header and body lines of at most 100 characters.
- A suppression comment (`eslint-disable`, `@ts-expect-error`, `// Stryker disable`) says why, on the
  same line, in words a reviewer can check.
- Public API is what `package.json` `exports` lists; everything else can change freely.

## Public API map

One row per entry point `package.json` exports. The table is generated: describe a new entry point in
`docs/surface.json`, then run `npx internal-package-contract generate`.

<!-- ipc:begin entry-points -->

| Export                                         | Source                      | Environment                                    | Tier         | Purpose                                                                                                                                             |
| ---------------------------------------------- | --------------------------- | ---------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@maverickcer/error-cap`                       | `src/`                      | isomorphic, zero deps                          | Experimental | Normalize any thrown value into one typed, serializable error with a message id and a next step; plus tryCatch, localization and reports.           |
| `@maverickcer/error-cap/result`                | `src/result-entry/index.ts` | isomorphic, zero deps, ES2020, no normalizer   | Experimental | Pairs, definitions, redaction and the guarded call for code that must stay small, such as a browser bundle.                                         |
| `@maverickcer/error-cap/http`                  | `src/http/`                 | isomorphic, zero deps                          | Experimental | Turn an error into an HTTP response description or an RFC 9457 problem details object, public data only.                                            |
| `@maverickcer/error-cap/stripe`                | `src/stripe/`               | isomorphic, zero deps                          | Experimental | Recognize Stripe errors from SDK objects or raw bodies and map them to error definitions with next steps.                                           |
| `@maverickcer/error-cap/fetch`                 | `src/fetch/`                | isomorphic, zero deps                          | Experimental | Recognize network failures and HTTP error responses from fetch and undici, by code and status.                                                      |
| `@maverickcer/error-cap/database`              | `src/database/`             | isomorphic, zero deps                          | Experimental | Recognize PostgreSQL, MySQL and SQLite errors by code and map them to error definitions.                                                            |
| `@maverickcer/error-cap/conformance`           | `src/conformance/`          | isomorphic, zero deps                          | Experimental | Case lists that check your own parser, database driver, message resolver, error store or source reader against its contract, in any test framework. |
| `@maverickcer/error-cap/standard-schema`       | `src/standard-schema/`      | isomorphic, zero deps                          | Experimental | Turn Standard Schema validation issues into field problems with message ids.                                                                        |
| `@maverickcer/error-cap/valibot`               | `src/valibot/`              | isomorphic, zero deps                          | Experimental | Turn Valibot issues into localized field messages without importing Valibot.                                                                        |
| `@maverickcer/error-cap/tooling`               | `src/tooling/`              | isomorphic, zero deps                          | Experimental | Plan the error report files, parse the report arguments and compare a plan with what is on disk, all as pure functions.                             |
| `@maverickcer/error-cap/node`                  | `src/node/`                 | Node.js                                        | Experimental | Attach the source snippet around the failing line, from the text your read function returns.                                                        |
| `@maverickcer/error-cap/docs`                  | `src/docs/`                 | Node.js build tool (needs the typescript peer) | Experimental | Keep the @error lines of TypeDoc comments in step with your error definitions (also the error-cap docs command).                                    |
| `@maverickcer/error-cap/redaction-corpus.json` | `redaction-corpus.json`     | any, data only                                 | Experimental | Strings a redaction rule must hide and strings it must keep, for another package to test its own rule against.                                      |

<!-- ipc:end entry-points -->
