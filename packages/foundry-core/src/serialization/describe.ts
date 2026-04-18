// Pure helper to re-serialize descriptors with a stable key order. The
// `describe()` on each primitive already returns a well-formed descriptor;
// this module is the canonical place to (a) normalize key order for on-disk
// output and (b) expose the stable ordering to tests.

import type { StepDescriptor } from '../types.ts'

const STABLE_KEYS = ['id', 'kind', 'input_schema', 'output_schema', 'config', 'children'] as const

/**
 * Produce a StepDescriptor whose top-level keys are ordered `id`, `kind`,
 * `input_schema`, `output_schema`, `config`, `children`. Nested children
 * are recursively reordered.
 *
 * @example
 * const yaml_ready = normalize_descriptor(my_step.describe())
 */
export const normalize_descriptor = (desc: StepDescriptor): StepDescriptor => {
  const normalized_children = desc.children?.map(normalize_descriptor)
  const out: StepDescriptor = {
    id: desc.id,
    kind: desc.kind,
    ...(desc.input_schema !== undefined ? { input_schema: desc.input_schema } : {}),
    ...(desc.output_schema !== undefined ? { output_schema: desc.output_schema } : {}),
    config: desc.config,
    ...(normalized_children !== undefined ? { children: normalized_children } : {}),
  }
  return out
}

/**
 * The canonical descriptor key order. Exposed so tests can assert the
 * on-disk ordering without hard-coding the tuple elsewhere.
 *
 * @example
 * expect(STABLE_DESCRIPTOR_KEYS).toEqual([
 *   'id', 'kind', 'input_schema', 'output_schema', 'config', 'children',
 * ])
 */
export const STABLE_DESCRIPTOR_KEYS: readonly string[] = STABLE_KEYS
