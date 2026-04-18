// Stable-order YAML/JSON serializers for workflow descriptors. YAML is the
// primary on-disk format; JSON is supported as an alternate. Both round-trip
// losslessly back into a descriptor.

import { parse as yaml_parse, stringify as yaml_stringify } from 'yaml'

import type { StepDescriptor } from '../types.ts'
import { normalize_descriptor } from './describe.ts'

/**
 * Serialize a descriptor to YAML with the alpha's stable field order.
 *
 * @example
 * const yaml_text = descriptor_to_yaml(my_step.describe())
 */
export const descriptor_to_yaml = (desc: StepDescriptor): string =>
  yaml_stringify(normalize_descriptor(desc), { indent: 2 })

/**
 * Parse a YAML string into a descriptor. Throws if the input is not valid
 * YAML; schema validation of the descriptor happens at {@link hydrate}
 * time.
 *
 * @example
 * const desc = yaml_to_descriptor(yaml_text)
 */
export const yaml_to_descriptor = (yaml_text: string): StepDescriptor => {
  const parsed = yaml_parse(yaml_text)
  return parsed as StepDescriptor
}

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
 * descriptor.
 *
 * @example
 * const desc = json_to_descriptor(json_text)
 */
export const json_to_descriptor = (json_text: string): StepDescriptor =>
  JSON.parse(json_text) as StepDescriptor
