// Validation issues become public field problems; the path and a problem code are sent, the issue text is not.
import { normalizeValidationIssues } from "@maverickcer/error-cap/standard-schema"
import { toClientError } from "@maverickcer/error-cap"

const error = normalizeValidationIssues([
  { message: "Required", path: ["email"] },
  { message: "Too short", path: ["password"] },
])
console.log(error.identity.code)
console.log(JSON.stringify(toClientError(error), null, 2))
