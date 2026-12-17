# Security policy

## Reporting a vulnerability

Report privately through this repository's **Security** tab with **Report a vulnerability**
([how private reporting works](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)).
If that form is unavailable, open a public issue that says only "requesting a private security contact" with no
details, and a maintainer will follow up. Please do not disclose the substance of a suspected
vulnerability in a public issue before it has been triaged.

## What this repo's contract already enforces

`npm run contract` runs these on every pull request. A ruleset on the default branch that requires that job is a step
for the repository owner:

- Dependency vulnerability scanning (`SecurityDeps`: `npm audit` against a dated exception
  list at `.repo-contract/exceptions/security-deps.json`, not silently ignored findings).
- Secret scanning (`SecuritySecrets`, via secretlint).
- Supply-chain review (`SecuritySocket`, via Socket.dev) of the version already published, and the open
  code-scanning alerts of the ref being built (`CodeScanning`).
- A check that the default branch's ruleset blocks deletion and force-pushes, requires a pull request
  with the `contract` status check and resolved review threads (`BranchProtection`). The contract verifies
  the ruleset, which `internal-package-contract init --github` creates.
- A published tarball containing only the files `package.json`'s `files` allowlist names (`GitHygiene`
  requires the field; `PackedConsumer` installs the packed tarball and imports every entry point).

## What the library does with error text

`toLogProperties` writes line breaks, U+2028, U+2029 and other control characters in every string as escapes
(`\n`, `\u001b`), so text inside an error cannot start a line of its own in a log file. Public text from
definitions has control characters in placeholder values replaced by a space. `diagnostics: "full"` is unredacted text: only sensitive keys in structured data and the `values` you pass are hidden by
name; a URL's user part and listed token and number formats are also replaced where seen (`PRIVACY.md`).

Exported functions ignore values inherited from `Object.prototype` for the option and member names listed in
`test/pollution-names.ts`. Exceptions: `syncDocs`, which runs the TypeScript compiler; and `then` and `return`,
which JavaScript itself reads, so an inherited value for either can change results or make a call fail. This is not
general protection against prototype pollution.

## Supported versions

Only the latest published version receives security fixes. There is no long-term-support branch. This is
policy, not a mechanism.

## Dependency update time frames

error-cap ships no third-party runtime dependency. For the tools that build and test it, a known vulnerability is fixed,
or the tool replaced, within these times of its advisory:

- Critical: 7 days
- High: 14 days
- Moderate: 30 days
- Low: 90 days

Routine version updates are proposed every week (`.github/dependabot.yml`).

## Commands that load code

`npx @maverickcer/error-cap report` imports the definitions module you name, and so runs its top-level code. `npx @maverickcer/error-cap docs` loads the
`typescript` package installed in your project. Run both only on a project you trust, as you would its build.

## Cryptography

error-cap does no cryptography: it creates no key, hash, MAC, signature, ciphertext or random value, and it sets no
TLS option. `test/pq-policy.test.ts` fails if a source file starts to.
