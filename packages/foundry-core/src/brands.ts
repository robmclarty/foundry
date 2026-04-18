// Nominal/branded string types. Identity matters for HarnessName, ProviderName,
// and StepId; treating them as opaque string tags prevents a bare `string` from
// being threaded into a position that demands one of these names.

declare const foundry_brand: unique symbol

export type HarnessName = string & { readonly [foundry_brand]: 'HarnessName' }
export type ProviderName = string & { readonly [foundry_brand]: 'ProviderName' }
export type StepId = string & { readonly [foundry_brand]: 'StepId' }

const NAME_PATTERN = /^[a-z][a-z0-9_-]*$/i
const ID_PATTERN = /^[a-z][a-z0-9_-]*$/i

/**
 * Construct a HarnessName. Rejects empty strings and enforces a
 * letter-leading identifier shape so serialized workflow files stay
 * portable across filesystems and registries.
 *
 * @example
 * const mock = harness_name('mock')
 * const live = harness_name('claude-code')
 */
export const harness_name = (raw: string): HarnessName => {
  if (!NAME_PATTERN.test(raw)) {
    throw new Error(`harness_name: invalid name "${raw}" (expect leading letter, then [a-z0-9_-]*)`)
  }
  return raw as HarnessName
}

/**
 * Construct a ProviderName. Same shape rules as {@link harness_name}.
 *
 * @example
 * const anthropic = provider_name('anthropic')
 */
export const provider_name = (raw: string): ProviderName => {
  if (!NAME_PATTERN.test(raw)) {
    throw new Error(`provider_name: invalid name "${raw}" (expect leading letter, then [a-z0-9_-]*)`)
  }
  return raw as ProviderName
}

/**
 * Construct a StepId. Ids must be unique within a workflow but the brand
 * itself only enforces the shape constraint.
 *
 * @example
 * const plan_id = step_id('plan')
 */
export const step_id = (raw: string): StepId => {
  if (!ID_PATTERN.test(raw)) {
    throw new Error(`step_id: invalid id "${raw}" (expect leading letter, then [a-z0-9_-]*)`)
  }
  return raw as StepId
}
