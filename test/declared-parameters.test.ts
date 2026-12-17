import { describe, expect, it } from "vitest"
import { defineError, fail, normalizeError, toClientError } from "../src/index.js"

// A declared parameter is the developer's own value: a path or an identifier in it is not a secret.
const PATHS = [
  "assets[0].variants.thumbnail.sourceRecord.creation.digitalSourceType",
  "src/components/image-card/image-card.stories.tsx",
  "/Users/someone/project/assets/2026/12/photo-final-version-2.avif",
  "record.provenance.contentCredentials.manifest.assertions.actions",
  "heroImageLandscapeExtraLargeRetina2xWebpFallbackVariant",
  "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0",
  "public.details.tokenCount",
  "password",
]
const Defined = defineError({
  namespace: "APP",
  code: "PATHED",
  category: "validation",
  publicMessage: "Missing {path}.",
  troubleshooting: null,
  parameters: { path: { type: "text", reason: "the field's own path" } },
  developerFix: "Add {path}.",
})

describe("a declared text parameter is published as given", () => {
  it.each(PATHS)("%s", (path) => {
    const made = normalizeError(Defined.create({ parameters: { path } }), {
      definitions: [Defined],
    })
    const [, failed] = fail(Defined, { parameters: { path } })
    for (const error of [made, failed]) {
      expect(error.public.message).toBe(`Missing ${path}.`)
      expect(toClientError(error).message).toBe(`Missing ${path}.`)
      expect(toClientError(error).parameters).toEqual({ path })
    }
  })
})
