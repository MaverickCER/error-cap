import { defineError, ERROR_DOCS_BASE, type ErrorDefinition } from "../definitions/index.js"
import type {
  ErrorCategory,
  ErrorLevel,
  RetryMetadata,
  TroubleshootingAction,
} from "../types/index.js"

/** What every definition an adapter builds shares. */
interface FactoryOptions<Ns extends string> {
  /** The namespace of every code, such as "STRIPE". */
  readonly namespace: Ns
  /** The groups every definition belongs to. */
  readonly groups: readonly string[]
  /** The package that owns the definitions, for example "@maverickcer/error-cap/stripe". */
  readonly owner: string
  /** The HTTP status each code suggests, keyed by the short code. A code with no entry suggests 500. */
  readonly statuses?: Readonly<Record<string, number>>
  /** What a developer does about each code, keyed by the short code. */
  readonly fixes?: Readonly<Record<string, string>>
  /** The troubleshooting text and action used when a definition does not give its own. */
  readonly fallbackTroubleshooting: {
    readonly text: string
    readonly action: TroubleshootingAction
  }
}

/**
 * Adapters share one shape for their definitions, so this builds the per-adapter `def` helper once.
 * The helper takes a code, a category and a public message. Retry defaults to `unknown` and troubleshooting
 * defaults to the fallback.
 *
 * @param options - The namespace, groups, owner and fallback troubleshooting shared by the adapter's definitions.
 * @returns A function that builds one definition from a code, category, message and optional retry, troubleshooting and level.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs.
 * @example
 * ```ts
 * import { createDefinitionFactory } from "../definition-factory/index.js"
 *
 * const def = createDefinitionFactory({
 *   namespace: "MAIL",
 *   groups: ["mail"],
 *   owner: "error-cap/mail",
 *   fallbackTroubleshooting: { text: "Try again later.", action: "retry-later" },
 * })
 * const BOUNCED = def("BOUNCED", "unavailable", "The message bounced.")
 * ```
 */
export function createDefinitionFactory<Ns extends string>(
  options: FactoryOptions<Ns>,
): <C extends string>(
  code: C,
  category: ErrorCategory,
  publicMessage: string,
  retry?: RetryMetadata,
  troubleshooting?: { readonly text: string; readonly action: TroubleshootingAction },
  level?: ErrorLevel,
) => ErrorDefinition<Ns, C> {
  return <C extends string>(
    code: C,
    category: ErrorCategory,
    publicMessage: string,
    retry: RetryMetadata = { retryable: "unknown" },
    troubleshooting: {
      readonly text: string
      readonly action: TroubleshootingAction
    } = options.fallbackTroubleshooting,
    level?: ErrorLevel,
  ): ErrorDefinition<Ns, C> =>
    defineError({
      namespace: options.namespace,
      code,
      category,
      publicMessage,
      retry,
      troubleshooting,
      groups: options.groups,
      httpStatus: options.statuses?.[code] ?? 500,
      docs: `${ERROR_DOCS_BASE}/${options.namespace}.${code}`,
      // `defineError` reads an undefined member as absent; the casts only satisfy the optional member types.
      developerFix: options.fixes?.[code] as string,
      level: level as ErrorLevel,
      owner: options.owner,
    })
}
