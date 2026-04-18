// Structural Zod schema for the serialized `StepDescriptor` envelope.
// Applied at the parse seam in `yaml.ts` (both JSON and YAML paths) so an
// external file can never sneak a malformed envelope past the boundary;
// kind-specific `config` validation still lives in `hydrate.ts`.

import { z } from 'zod'

import type { StepDescriptor } from '../types.ts'

const STEP_KIND_SCHEMA = z.enum(['script', 'agent', 'composite'])

const RECORD_UNKNOWN = z.record(z.string(), z.unknown())

// z.ZodType<T> is invariant in T, and Zod's inferred output uses plain
// `Record<string, unknown>` where StepDescriptor carries the Readonly<>
// markers. The cast erases that mismatch: the runtime shape is identical
// and consumers receive the canonical StepDescriptor.

/**
 * Recursive schema matching {@link StepDescriptor}. Top-level keys are
 * strict — unknown envelope fields are rejected — but `config`,
 * `input_schema`, and `output_schema` are open records because their
 * contents are primitive-specific and validated later by `hydrate`.
 *
 * @example
 * const desc = STEP_DESCRIPTOR_SCHEMA.parse(JSON.parse(raw))
 */
export const STEP_DESCRIPTOR_SCHEMA: z.ZodType<StepDescriptor> = z.lazy(() =>
  z
    .object({
      id: z.string(),
      kind: STEP_KIND_SCHEMA,
      input_schema: RECORD_UNKNOWN.optional(),
      output_schema: RECORD_UNKNOWN.optional(),
      config: RECORD_UNKNOWN,
      children: z.array(STEP_DESCRIPTOR_SCHEMA).optional(),
    })
    .strict(),
) as unknown as z.ZodType<StepDescriptor>
