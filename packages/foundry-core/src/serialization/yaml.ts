// Stable-order YAML/JSON serializers for workflow descriptors. YAML is the
// primary on-disk format; JSON is supported as an alternate. Both round-trip
// losslessly back into a descriptor, and both parse paths validate the
// descriptor envelope via STEP_DESCRIPTOR_SCHEMA; kind-specific config
// validation continues to happen at hydrate time.

import { parse as yaml_parse, stringify as yaml_stringify } from 'yaml'

import type { StepDescriptor } from '../types.ts'
import { normalize_descriptor } from './describe.ts'
import { STEP_DESCRIPTOR_SCHEMA } from './step_descriptor_schema.ts'

/**
 * Serialize a descriptor to YAML with the alpha's stable field order.
 *
 * @example
 * const yaml_text = descriptor_to_yaml(my_step.describe())
 */
export const descriptor_to_yaml = (desc: StepDescriptor): string =>
  yaml_stringify(normalize_descriptor(desc), { indent: 2 })

/**
 * Parse a YAML string into a descriptor. Throws on malformed YAML or on a
 * descriptor envelope that does not match {@link STEP_DESCRIPTOR_SCHEMA};
 * primitive-specific `config` validation continues to happen at
 * {@link hydrate} time.
 *
 * @example
 * const desc = yaml_to_descriptor(yaml_text)
 */
export const yaml_to_descriptor = (yaml_text: string): StepDescriptor =>
  STEP_DESCRIPTOR_SCHEMA.parse(yaml_parse(yaml_text))

/**
 * Serialize to JSON with the stable field order (useful for diff-friendly
 * snapshots).
 *
 * @example
 * const json = descriptor_to_json(my_step.describe())
 * console.log(json)
 */
export const descriptor_to_json = (desc: StepDescriptor): string =>
  JSON.stringify(normalize_descriptor(desc), null, 2)

/**
 * Parse a JSON string produced by {@link descriptor_to_json} back into a
 * descriptor. Validates the envelope via {@link STEP_DESCRIPTOR_SCHEMA}.
 *
 * @example
 * const desc = json_to_descriptor(json_text)
 */
export const json_to_descriptor = (json_text: string): StepDescriptor =>
  STEP_DESCRIPTOR_SCHEMA.parse(JSON.parse(json_text))
