// The small entry for code that must not load the normalizer: results, definitions, redaction and the guarded call.
// It imports no parser, no thrown-value inspection and no serializer. `test/result-entry.test.ts` checks the import graph.
export { isBuiltError, isNormalizedError } from "../built/index.js"
export {
  CORE_CALLBACK_FAILED,
  CORE_CANCELLED,
  CORE_INTERNAL_DEFECT,
  CORE_INVALID_INPUT,
  CORE_TIMEOUT,
  CORE_UNKNOWN,
  CORE_UNSUPPORTED_RUNTIME,
  coreErrors,
  defineError,
  defineErrorCatalog,
  defineErrors,
  isErrorDefinition,
} from "../definitions/index.js"
export type {
  DefinitionSource,
  ErrorCatalog,
  ErrorDefinition,
  ErrorDefinitionInput,
  ErrorInit,
} from "../definitions/index.js"
export { errorDocsUrl, isErrorCode, normalizeErrorsBaseUrl } from "../codes/index.js"
export { guard } from "../guard/index.js"
export type { GuardOptions } from "../guard/index.js"
export { hasCode, isAnyError, isError } from "../identify/index.js"
export { DEFAULT_LIMITS, resolveLimits } from "../limits/index.js"
export { fromProblemDetails, rebuildError } from "../problem-details/index.js"
export { containsSecret, createRedactionPolicy } from "../redaction/index.js"
export type { RedactionPolicy, RedactionPolicyOptions } from "../redaction/index.js"
export {
  all,
  err,
  fail,
  internalDefect,
  invalidInput,
  isErr,
  isOk,
  match,
  ok,
  unwrapOr,
} from "../result/index.js"
export type { ErrOf, FailOptions, OkOf, Result } from "../result/index.js"
export { ERROR_LEVELS, PROBLEM_CODES, TROUBLESHOOTING_ACTIONS } from "../types/index.js"
export type {
  CustomCategory,
  DeprecationInfo,
  DiagnosticErrorData,
  ErrorCategory,
  ErrorContext,
  ErrorIdentity,
  ErrorLevel,
  ErrorOrigin,
  JsonValue,
  NormalizedError,
  ParameterSpec,
  ParameterValue,
  ProblemCode,
  PublicFieldProblem,
  PublicErrorData,
  ResourceLimits,
  RetryMetadata,
  Retryability,
  SourceSnippet,
  TroubleshootingAction,
  TroubleshootingData,
  TruncationKind,
  TruncationRecord,
} from "../types/index.js"
export type { AbortSignalLike } from "../wait/index.js"
