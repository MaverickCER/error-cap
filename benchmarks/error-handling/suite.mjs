// error-cap benchmark suite. Read WRITING-BENCHMARKS.md first: it explains what to measure, how, and
// how to document it. `defineSuite` REFUSES a suite whose documentation is missing or a placeholder.
//
// Run:    npm run benchmark          (full ladder, writes results.json and BENCHMARKS.md)
//         Add the --quick flag through npm for a smoke test. Never commit its output.
//         npm run benchmark:check    (validates the documentation only; fast, runs in CI)
//
// Recorded figures: after a merge that touches `src/` or this folder, the Benchmark record workflow runs the suite
// on the merge commit and opens a pull request with results.json, BENCHMARKS.md and the history. Merge that pull
// request; it is the only way figures reach the repository.

import { defineSuite } from "internal-package-contract/benchmark"
// Import the package the way a consumer does (its built entry point), never a source path.
import {
  fromProblemDetails,
  guard,
  internalDefect,
  invalidInput,
  normalizeError,
  rebuildError,
  stringifyError,
  toClientError,
  toLogProperties,
  toOtelAttributes,
  tryCatch,
} from "../../dist/index.js"

const plain = new Error("boom")
const personal = new Error("failed for jane.doe@example.com from 203.0.113.42 with token=abc123")
const withCause = Object.assign(new Error("outer", { cause: new Error("inner") }), { code: "E1" })
const normalized = normalizeError(withCause)

const ERROR_FIELDS = [
  "aggregate",
  "category",
  "causes",
  "context",
  "deprecated",
  "diagnostics",
  "groups",
  "identity",
  "level",
  "public",
  "retry",
  "schemaVersion",
  "truncated",
]

/** Accounts for every field of a normalized error passed as the parameter called `name`. */
function errorFields(why, name = "error") {
  return Object.fromEntries(ERROR_FIELDS.map((field) => [`${name}.${field}`, `fixed: ${why}`]))
}

/** Accounts for every key of the options of `fail`, which `invalidInput` and `internalDefect` take. */
function failOptions(why) {
  return Object.fromEntries(
    ["context", "diagnostics", "groups", "limits", "normalizeCause", "onError", "redaction"].map(
      (key) => [`options.${key}`, `fixed: ${why}`],
    ),
  )
}

const problemBody = {
  type: "about:blank",
  title: "Unknown",
  status: 500,
  detail: "Something went wrong.",
  code: "CORE.UNKNOWN",
  category: "unknown",
  retryable: "unknown",
}
const storedError = { identity: { code: "CORE.TIMEOUT" } }

const STARTUP =
  "Runs once when the app starts, so traffic does not multiply its cost; not measured."
const BUILD_TIME =
  "A build-time or CI tool that runs once per release, never on a request; not measured."
const WRAPPER = (inner) =>
  `A thin wrapper over ${inner}, which is benchmarked, so its cost is that function's plus a constant.`
const NOT_YET = (why) => `Not measured yet: ${why}`

const NOT_BENCHMARKED = {
  ...Object.fromEntries(
    [
      "createDatabaseErrorParser",
      "createFetchErrorParser",
      "createCancellationParser",
      "createStandardSchemaParser",
      "createValibotParser",
      "createNormalizer",
      "createMessageResolver",
      "createRedactionPolicy",
      "createErrorStore",
      "defineError",
      "defineErrorCatalog",
      "defineErrors",
      "httpStatusFrom",
      "resolveLimits",
    ].map((name) => [name, STARTUP]),
  ),
  ...Object.fromEntries(
    [
      "syncDocs",
      "updateComment",
      "buildDefaultCatalog",
      "catalogFromReport",
      "createErrorReport",
      "definitionsFromReport",
      "mergeReports",
      "planErrorReport",
      "compareReportPlan",
      "parseReportArguments",
      "renderErrorReportMarkdown",
      "reportDrift",
      "verifyCatalog",
    ].map((name) => [name, BUILD_TIME]),
  ),
  runCases: "runs an adapter author's conformance cases in their tests; not on a request path",
  redactionCases:
    "builds test cases from a corpus, in a package's own tests; not on a request path",
  containsSecret: WRAPPER("the same scan redaction runs on every message"),
  serializeError: WRAPPER("stringifyError's serialization step"),
  toHttpResponse: WRAPPER("serializeError plus a copy of two headers"),
  toProblemDetails: WRAPPER("toClientError plus four constant fields"),
  toProblemResponse:
    "Checks one problem object and builds two or three headers; there is no work to measure.",
  isErrorCode: "Splits one short code and tests two patterns; there is no work to measure.",
  errorDocsUrl: "Checks one code, parses one URL and joins them; there is no work to measure.",
  fail: WRAPPER("normalizeError for an error a definition just created"),
  unwrapOr: "Reads two array elements; there is no work to measure.",
  hasCode:
    "Reads one or two fields and compares them with one string; there is no work to measure.",
  match: "Runs one of two callbacks the caller supplies; its own cost is one branch.",
  logLevelOf: "Returns one field of the error; there is no work to measure.",
  isError: "One string comparison per call; there is no work to measure.",
  isAnyError: "One lookup in a small set per call; there is no work to measure.",
  enrichError: WRAPPER("a bounded merge of two small context objects"),
  fieldProblems: NOT_YET(
    "it reads the validation issues the parser kept, at most 50, so its cost is bounded by a constant.",
  ),
  fingerprintOf: NOT_YET(
    "it hashes one short string per error, so its cost is bounded by a constant.",
  ),
  deserializeError: NOT_YET(
    "it validates the same fields serializeError writes, so its cost has the same order.",
  ),
  parseAcceptLanguage: NOT_YET("it splits one header of at most a fixed number of ranges."),
  matchLocale: NOT_YET(
    "it compares a short list of requested tags with a short list of supported ones.",
  ),
  parseOrigin: NOT_YET("it scans at most 200 stack lines."),
  extractSnippet: NOT_YET("it slices at most 201 characters and redacts them."),
  renderSnippet: "Joins three short strings; there is no work to measure.",
  withSnippet: WRAPPER("extractSnippet"),
  attachSourceSnippet:
    "Reads a source file from disk, so it measures the disk, not the package; development use only.",
  normalizeHttpResponse: WRAPPER("normalizeError for a response-shaped value"),
  normalizeValidationIssues: WRAPPER("normalizeError with at most 50 issues"),
  normalizeValibotIssues: WRAPPER("normalizeError with at most 50 issues"),
}

function loop(n, step) {
  let total = 0
  for (let i = 0; i < n; i += 1) total += step()
  return total
}

export default defineSuite({
  package: { name: "error-cap", bundleFiles: ["dist/index.js"] },
  notBenchmarked: NOT_BENCHMARKED,

  workload: {
    unit: "error",
    description:
      "One thrown error normalized and answered to a client. A request that fails usually handles one to a few errors, and a retry storm or a batch job handles hundreds, so 640 is the size a busy handler sees.",
    typicalN: 640,
  },

  endToEnd: {
    purpose:
      "Shows what a team pays, per failed operation, to turn a thrown value into a safe client answer instead of reading its message directly. This is the floor of the package's cost.",
    baseline: {
      description:
        "A loop of n calls that read the message of a plain Error, with no package involved.",
      run: (n) => loop(n, () => plain.message.length),
      setup: (n) => n,
    },
    withPackage: {
      description:
        "The same loop of n calls, each normalizing a plain Error and building the client answer with toClientError.",
      call: (n) => loop(n, () => toClientError(normalizeError(plain)).message.length),
      input: (n) => [n],
    },
    variables: [
      {
        name: "errors per operation",
        how: "swept",
        description: "The tier axis: how many errors one operation normalizes and answers.",
      },
      {
        name: "error shape",
        how: "fixed",
        value: "plain Error, no cause, no personal data",
        description:
          "The smallest realistic input. Shapes with causes and personal data are measured per function.",
      },
      {
        name: "runtime",
        how: "fixed",
        value: "node",
        description: "Measured on Node only; Bun and Deno are not benchmarked.",
      },
    ],
  },

  functions: [
    {
      id: "normalize-error",
      name: "normalizeError",
      why: "Every error passes through it once, so its cost is paid on every failure path.",
      poorPerformanceMeans:
        "Failures get slower exactly when load is highest, and a retry storm multiplies the slowdown.",
      expectedComplexity: "linear",
      complexityReason:
        "Each call inspects one error of bounded size (limits cap depth, properties and string length), so n calls cost n times a constant.",
      variables: [
        { name: "errors per operation", how: "swept", description: "The tier axis." },
        {
          name: "error shape",
          how: "variant",
          description:
            "A plain Error and an error with a cause and a code are measured by the cause-and-code entry below.",
        },
      ],
      notCovered: [
        {
          name: "concurrent callers",
          reason:
            "normalize is synchronous and a normalizer keeps no per-call state, so concurrency cannot change its cost.",
        },
        {
          name: "hostile input at the limits",
          reason:
            "Limit behavior is covered by the unit tests; a benchmark would only show the capped cost.",
        },
      ],
      covers: {
        normalizeError: {
          input: "fixed: a plain Error",
          "options.context": "fixed: defaults, so the built-in parsers and definitions only",
          "options.definitions": "fixed: defaults, so the built-in parsers and definitions only",
          "options.groups": "fixed: defaults, so the built-in parsers and definitions only",
          "options.hooks": "fixed: defaults, so the built-in parsers and definitions only",
          "options.diagnostics": "fixed: defaults, so the built-in parsers and definitions only",
          "options.includeStack": "fixed: defaults, so the built-in parsers and definitions only",
          "options.limits": "fixed: defaults, so the built-in parsers and definitions only",
          "options.parser": "fixed: defaults, so the built-in parsers and definitions only",
          "options.parsers": "fixed: defaults, so the built-in parsers and definitions only",
          "options.redaction": "fixed: defaults, so the built-in parsers and definitions only",
        },
      },
      inEndToEnd: { callsPerOperation: (n) => n, description: "Called once per error." },
      call: (n) => loop(n, () => normalizeError(plain).identity.code.length),
      input: (n) => [n],
    },
    {
      id: "normalize-error-personal",
      name: "normalizeError (cause, code and personal data)",
      why: "Real errors carry causes, codes and text that needs redaction, which is the expensive path.",
      poorPerformanceMeans:
        "Redaction of long messages would slow every failure that carries user text.",
      expectedComplexity: "linear",
      complexityReason:
        "Each call walks a bounded cause chain and runs a fixed set of linear redaction patterns over strings capped in length.",
      variables: [
        { name: "errors per operation", how: "swept", description: "The tier axis." },
        {
          name: "error shape",
          how: "fixed",
          value: "message with an email, an IP and a token; one cause",
          description: "Triggers every string redaction pass.",
        },
      ],
      notCovered: [
        {
          name: "aggregate errors",
          reason: "Their cost is the sum of their children, which this entry measures.",
        },
      ],
      covers: {
        normalizeError: {
          input: "fixed: an error with personal data and a cause",
          "options.context": "fixed: defaults, so every string redaction pass runs",
          "options.definitions": "fixed: defaults, so every string redaction pass runs",
          "options.groups": "fixed: defaults, so every string redaction pass runs",
          "options.hooks": "fixed: defaults, so every string redaction pass runs",
          "options.diagnostics": "fixed: defaults, so every string redaction pass runs",
          "options.includeStack": "fixed: defaults, so every string redaction pass runs",
          "options.limits": "fixed: defaults, so every string redaction pass runs",
          "options.parser": "fixed: defaults, so every string redaction pass runs",
          "options.parsers": "fixed: defaults, so every string redaction pass runs",
          "options.redaction": "fixed: defaults, so every string redaction pass runs",
        },
      },
      inEndToEnd: {
        callsPerOperation: () => 0,
        description: "Not part of the end-to-end loop, which uses a plain Error.",
      },
      call: (n) =>
        loop(n, () => normalizeError(Object.assign(personal, { cause: withCause })).causes.length),
      input: (n) => [n],
    },
    {
      id: "to-client-error",
      name: "toClientError",
      why: "It runs on every response that carries an error.",
      poorPerformanceMeans: "Every failing request pays the slowdown on its way to the client.",
      expectedComplexity: "linear",
      complexityReason: "Each call copies a fixed number of fields from one error.",
      variables: [
        { name: "errors per operation", how: "swept", description: "The tier axis." },
        {
          name: "message resolver",
          how: "fixed",
          value: "none",
          description: "No resolver, so no locale lookup.",
        },
      ],
      notCovered: [
        {
          name: "locale lookup",
          reason:
            "A resolver adds a map lookup per call; its cost depends on the app's catalog size.",
        },
      ],
      covers: {
        toClientError: {
          ...errorFields("a normalized error with a cause", "given"),
          "options.acceptLanguage":
            "not covered: used only with a resolver, which this entry leaves out",
          "options.locales": "not covered: used only with a resolver, which this entry leaves out",
          "options.values": "not covered: used only with a resolver, which this entry leaves out",
          "options.keepMessageId": "fixed: default (false), which copies one field fewer",
          "options.resolver": "fixed: none, so no locale lookup runs",
        },
      },
      inEndToEnd: { callsPerOperation: (n) => n, description: "Called once per error." },
      call: (n) => loop(n, () => toClientError(normalized).code.length),
      input: (n) => [n],
    },
    {
      id: "stringify",
      name: "stringifyError",
      why: "It runs when an error crosses a process boundary, such as a queue or a worker.",
      poorPerformanceMeans: "Errors sent between services get slower in proportion to their size.",
      expectedComplexity: "linear",
      complexityReason: "Each call serializes one error whose size the limits cap.",
      variables: [
        { name: "errors per operation", how: "swept", description: "The tier axis." },
        {
          name: "diagnostics",
          how: "fixed",
          value: "off",
          description: "The default, public-only output.",
        },
      ],
      notCovered: [
        {
          name: "diagnostics on",
          reason:
            "It adds the redacted message and stack; the cost grows with their capped length.",
        },
      ],
      covers: {
        stringifyError: {
          ...errorFields("a normalized error with a cause"),
          "options.diagnostics": "fixed: off, the default public-only output",
          "options.limits": "fixed: the default limits",
          "options.redaction": "fixed: the default policy",
          "options.definitions":
            "not covered: only rebuilding an unmarked public block reads them, and the benchmarked errors are built ones",
        },
      },
      inEndToEnd: { callsPerOperation: () => 0, description: "Not part of the end-to-end loop." },
      call: (n) => loop(n, () => stringifyError(normalized).length),
      input: (n) => [n],
    },
    {
      id: "to-log-properties",
      name: "toLogProperties",
      why: "It runs once for every error that is logged, which is usually every error.",
      poorPerformanceMeans: "Logging an error costs more than the work that failed.",
      expectedComplexity: "linear",
      complexityReason:
        "Each call copies a fixed number of fields from one error whose size the limits cap.",
      variables: [
        { name: "errors per operation", how: "swept", description: "The tier axis." },
        {
          name: "diagnostics",
          how: "fixed",
          value: "present",
          description: "The normalized error carries diagnostics, which the properties include.",
        },
      ],
      notCovered: [
        {
          name: "snippet and origin",
          reason: "They add two short strings; the unit tests cover their content.",
        },
      ],
      covers: {
        toLogProperties: {
          ...errorFields("a normalized error with a cause and diagnostics", "given"),
          options: "fixed: none, so the default redaction policy applies to an unbuilt error",
        },
      },
      inEndToEnd: { callsPerOperation: () => 0, description: "Not part of the end-to-end loop." },
      call: (n) => loop(n, () => Object.keys(toLogProperties(normalized)).length),
      input: (n) => [n],
    },
    {
      id: "guard",
      name: "guard (success path)",
      why: "It wraps calls in code that must stay small, such as a browser bundle, where the success path is by far the most common.",
      poorPerformanceMeans: "Every guarded call, successful or not, pays the wrapper's cost.",
      expectedComplexity: "linear",
      complexityReason: "Each call runs one function and builds one result tuple.",
      variables: [
        { name: "calls per operation", how: "swept", description: "The tier axis." },
        {
          name: "outcome",
          how: "fixed",
          value: "success",
          description: "The failure path is the invalid-input entry.",
        },
      ],
      notCovered: [
        {
          name: "timeouts and signals",
          reason: "They make the call asynchronous and add a timer; the unit tests cover them.",
        },
      ],
      covers: {
        guard: {
          work: "fixed: a synchronous function that returns",
          options: "fixed: none, so the call stays synchronous",
        },
      },
      inEndToEnd: { callsPerOperation: () => 0, description: "Not part of the end-to-end loop." },
      call: (n) => loop(n, () => guard(() => 1)[0]),
      input: (n) => [n],
    },
    {
      id: "invalid-input",
      name: "invalidInput",
      why: "It builds the error for every call that got input it cannot use, which is the usual failure of a public function.",
      poorPerformanceMeans:
        "Rejecting bad input costs more than doing the work, so a flood of bad requests costs more than good ones.",
      expectedComplexity: "linear",
      complexityReason: "Each call builds one error of bounded size from two short strings.",
      variables: [
        { name: "calls per operation", how: "swept", description: "The tier axis." },
        {
          name: "outcome",
          how: "fixed",
          value: "error",
          description: "The function only returns the failure.",
        },
      ],
      notCovered: [
        {
          name: "long parameter names",
          reason: "Strings are capped in length, so the cost has a constant bound.",
        },
      ],
      covers: {
        invalidInput: {
          parameter: "fixed: a short name",
          expected: "fixed: a short description",
          ...failOptions("none, so the defaults apply"),
        },
      },
      inEndToEnd: { callsPerOperation: () => 0, description: "Not part of the end-to-end loop." },
      call: (n) =>
        loop(n, () => invalidInput("limit", "a positive integer")[1].identity.code.length),
      input: (n) => [n],
    },
    {
      id: "internal-defect",
      name: "internalDefect",
      why: "It builds the error for a state a package's own code rules out, with the caught value as the cause.",
      poorPerformanceMeans: "A defect that repeats under load makes every repeat slower.",
      expectedComplexity: "linear",
      complexityReason: "Each call builds one error and reads the type name and code of one cause.",
      variables: [
        { name: "calls per operation", how: "swept", description: "The tier axis." },
        {
          name: "cause",
          how: "fixed",
          value: "a plain Error",
          description: "The common case: something was caught.",
        },
      ],
      notCovered: [
        {
          name: "no cause",
          reason: "It skips the cause step, so it is cheaper than the case measured.",
        },
      ],
      covers: {
        internalDefect: {
          thrown: "fixed: a plain Error",
          ...failOptions("none, so the defaults apply"),
        },
      },
      inEndToEnd: { callsPerOperation: () => 0, description: "Not part of the end-to-end loop." },
      call: (n) => loop(n, () => internalDefect(plain)[1].causes.length),
      input: (n) => [n],
    },
    {
      id: "from-problem-details",
      name: "fromProblemDetails",
      why: "It turns a problem body received from another service back into an error, once per failed upstream call.",
      poorPerformanceMeans:
        "A failing dependency makes every caller slower while it is already failing.",
      expectedComplexity: "linear",
      complexityReason:
        "Each call reads a fixed set of members from one body and builds one error.",
      variables: [
        { name: "bodies per operation", how: "swept", description: "The tier axis." },
        {
          name: "body shape",
          how: "fixed",
          value: "a body for CORE.UNKNOWN with no field problems",
          description: "The common case; field problems add at most a bounded list.",
        },
      ],
      notCovered: [
        {
          name: "field problems",
          reason: "They are capped at a fixed count, so they add a constant at most.",
        },
      ],
      covers: {
        fromProblemDetails: {
          body: "fixed: a body for CORE.UNKNOWN",
          sources: "fixed: none, so only the CORE definitions can match",
        },
      },
      inEndToEnd: { callsPerOperation: () => 0, description: "Not part of the end-to-end loop." },
      call: (n) => loop(n, () => fromProblemDetails(problemBody).identity.code.length),
      input: (n) => [n],
    },
    {
      id: "rebuild-error",
      name: "rebuildError",
      why: "It rebuilds a stored or received error so a mapper will publish it, once per such error.",
      poorPerformanceMeans:
        "Reading errors back from a queue or a store gets slower with every error.",
      expectedComplexity: "linear",
      complexityReason:
        "Each call reads a fixed set of members from one value and builds one error.",
      variables: [
        { name: "errors per operation", how: "swept", description: "The tier axis." },
        {
          name: "value shape",
          how: "fixed",
          value: "a stored error that holds only an identity code",
          description: "The smallest realistic input.",
        },
      ],
      notCovered: [
        {
          name: "parameters and retry advice",
          reason: "They add a bounded copy after redaction.",
        },
      ],
      covers: {
        rebuildError: {
          value: "fixed: a stored error with a code",
          sources: "fixed: none, so only the CORE definitions can match",
        },
      },
      inEndToEnd: { callsPerOperation: () => 0, description: "Not part of the end-to-end loop." },
      call: (n) => loop(n, () => rebuildError(storedError).identity.code.length),
      input: (n) => [n],
    },
    {
      id: "to-otel-attributes",
      name: "toOtelAttributes",
      why: "It runs once for every error that is attached to a span, which is usually every error.",
      poorPerformanceMeans: "Tracing an error costs more than the work that failed.",
      expectedComplexity: "linear",
      complexityReason: "Each call reads a fixed number of fields from one error.",
      variables: [
        { name: "errors per operation", how: "swept", description: "The tier axis." },
        {
          name: "exception attributes",
          how: "fixed",
          value: "off",
          description: "The default, which sets only the error type.",
        },
      ],
      notCovered: [
        {
          name: "exception attributes",
          reason: "They add three short strings, capped in length.",
        },
      ],
      covers: {
        toOtelAttributes: {
          ...errorFields("a normalized error with a cause"),
          options: "fixed: none, so only the error type is set",
        },
      },
      inEndToEnd: { callsPerOperation: () => 0, description: "Not part of the end-to-end loop." },
      call: (n) => loop(n, () => Object.keys(toOtelAttributes(normalized)).length),
      input: (n) => [n],
    },
    {
      id: "try-catch",
      name: "tryCatch (success path)",
      why: "It wraps calls that succeed far more often than they fail, so the success path is the one that matters.",
      poorPerformanceMeans: "Every wrapped call, successful or not, pays the wrapper's cost.",
      expectedComplexity: "linear",
      complexityReason: "Each call runs one function and builds one result tuple.",
      variables: [
        { name: "calls per operation", how: "swept", description: "The tier axis." },
        {
          name: "outcome",
          how: "fixed",
          value: "success",
          description: "The failure path is the normalize entry.",
        },
      ],
      notCovered: [
        {
          name: "timeouts and signals",
          reason: "They make the call asynchronous and add a timer; the unit tests cover them.",
        },
      ],
      covers: {
        tryCatch: {
          work: "fixed: a synchronous function that returns",
          options: "fixed: none, so the call stays synchronous",
        },
      },
      inEndToEnd: { callsPerOperation: () => 0, description: "Not part of the end-to-end loop." },
      call: (n) => loop(n, () => tryCatch(() => 1)[0]),
      input: (n) => [n],
    },
  ],
})
