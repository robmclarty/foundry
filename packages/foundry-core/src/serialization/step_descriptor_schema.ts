// Structural Zod schema for the serialized `StepDescriptor` envelope.
// Applied at the parse seam in `yaml.ts` (both JSON and YAML paths) so an
// external file can never sneak a malformed envelope past the boundary;
// kind-specific `config` validation still lives in `hydrate.ts`.

import { z } from 'zod'

import type { StepDescriptor } from '../types.ts'

const STEP_KIND_SCHEMA = z.enum(['script', 'agent', 'composite'])

const RECORD_UNKNOWN = z.record(z.string(), z.unknown())

/**
 * Recursive schema matching {@link StepDescriptor}. Top-level keys are
 * strict — unknown envelope fields are rejected — but `config`,
 * `input_schema`, and `output_schema` are open records because their
 * contents are primitive-specific and validated later by `hydrate`.
 *
 * The `as unknown as z.ZodType<StepDescriptor>` at the end is the standard
 * Zod lazy-recursion seam: `z.ZodType<T>` is invariant in T and Zod's
 * inferred output uses plain `Record<string, unknown>` where
 * StepDescriptor carries `Readonly<>` markers; the runtime shape is
 * identical so widening via the declared type is safe here.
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
  // oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
) as unknown as z.ZodType<StepDescriptor>
