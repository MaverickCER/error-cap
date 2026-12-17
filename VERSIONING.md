# Versioning

`error-cap` follows [Semantic Versioning](https://semver.org). Versions are produced by
[Changesets](https://github.com/changesets/changesets). No check detects a hand-edited version, so do not make one.

- **Patch**: Bug fixes and internal changes that do not alter the public API.
- **Minor**: Backwards-compatible additions. While the version is `0.x`, a breaking change is
  also released as a minor, and says so in its changeset.
- **Major**: Breaking changes to the public API, once the package is `1.0.0` or later.

The public API is whatever `package.json`'s `exports` map names. Anything else is private and may
change in any release.

## What the version number covers

Two checks compare each branch with the last release and fail unless its changeset declares a
large enough bump:

- **TypeScript API**: Every entry point in `exports` that exposes types (`ApiContract`).
- **Everything else a user can depend on** (`SurfaceContract`): the `--help` text and exit code of
  each `bin`, every JSON file `exports` serves (schemas and shared configs), and the inputs and
  outputs of the root `action.yml`. Removing or changing any of them is a breaking change; adding an
  optional flag, property or input is a minor change from `1.0.0`; rewording a description is a patch.

Neither check sees a change in behaviour behind an unchanged signature or `--help` text, or in the
files a command writes. Those are judged in review, and a changeset says so when they matter.

Every entry point in `docs/surface.json` is experimental: `@maverickcer/error-cap`, `@maverickcer/error-cap/http`, `@maverickcer/error-cap/stripe`, `@maverickcer/error-cap/fetch`, `@maverickcer/error-cap/database`, `@maverickcer/error-cap/standard-schema`, `@maverickcer/error-cap/valibot`, `@maverickcer/error-cap/node`, `@maverickcer/error-cap/docs`, `@maverickcer/error-cap/result`, `@maverickcer/error-cap/conformance`, `@maverickcer/error-cap/tooling` and `@maverickcer/error-cap/redaction-corpus.json`. The `error-cap docs` command is part of the `docs` surface. A later minor may add a member to `ErrorCategory`, `TroubleshootingAction` or `TruncationKind`, so a `switch` over one needs a default branch. The serialized error format has its own `schemaVersion`, and version 1 is the only readable version. Private: everything not exported by those entries.
