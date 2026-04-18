// Public entry for foundry-core. Only the symbols exported here are part
// of the alpha API. Keep this list small; adding a symbol here is a
// maintenance commitment.

// Result and combinators.
export type { Result } from './result.ts'
export { ok, err, map_result, flat_map_result } from './result.ts'

// Load-bearing types.
export type {
  Agent,
  AgentConfig,
  AgentExecutionConfig,
  AgentOutput,
  Budget,
  BudgetLimit,
  BudgetUsage,
  Capability,
  CapabilityRequest,
  Context,
  EngineEvent,
  GitInterface,
  Harness,
  InvokeRequest,
  Logger,
  LogLevel,
  Provider,
  ProviderEvent,
  Step,
  StepDescriptor,
  StepKind,
  Tool,
} from './types.ts'

// Error variants and their constructors.
export type {
  BudgetExceeded,
  CompositeChildFailed,
  HarnessUnavailable,
  ProviderError,
  SchemaViolation,
  StepError,
  StepErrorPhase,
  Timeout,
  UserAborted,
} from './errors.ts'
export {
  budget_exceeded,
  composite_child_failed,
  harness_unavailable,
  provider_error,
  schema_violation,
  timeout,
  user_aborted,
  STEP_ERROR_KINDS,
} from './errors.ts'

// Schemas.
export type { Schema } from './schema/schema.ts'
export { any_schema, infer_schema, validate_input, validate_output } from './schema/schema.ts'
export { parse_tagged_object } from './schema/parse_tagged_object.ts'
export type { ParseTaggedObjectResult, TaggedObject } from './schema/parse_tagged_object.ts'

// Utilities.
export { safe_stringify } from './util/safe_stringify.ts'

// Branded names.
export type { HarnessName, ProviderName, StepId } from './brands.ts'
export { harness_name, provider_name, step_id } from './brands.ts'

// Engine and context.
export { run } from './engine/run.ts'
export {
  make_budget,
  make_context,
  make_logger,
  make_memory_git,
  scope_child,
  type MakeContextOptions,
  type LogEntry,
} from './engine/context.ts'

// Primitives.
export { step } from './primitives/step.ts'
export type { StepFn, StepOptions } from './primitives/step.ts'
export { agent } from './primitives/agent.ts'
export type { AgentFactoryConfig } from './primitives/agent.ts'
export { sequence } from './primitives/sequence.ts'
export { parallel } from './primitives/parallel.ts'
export type { ParallelOutput } from './primitives/parallel.ts'
export { branch } from './primitives/branch.ts'
export type { BranchArm, BranchOptions } from './primitives/branch.ts'
export { loop } from './primitives/loop.ts'
export type { LoopOptions } from './primitives/loop.ts'
export { map } from './primitives/map.ts'
export type { MapOptions } from './primitives/map.ts'
export { with_feedback } from './primitives/with_feedback.ts'
export type { FeedbackInput, Verdict, WithFeedbackOptions } from './primitives/with_feedback.ts'
export { checkpoint } from './primitives/checkpoint.ts'
export { passthrough } from './primitives/passthrough.ts'
export { shadow_eval } from './primitives/shadow_eval.ts'
export type { ShadowEvalOptions, ShadowEvalVerdict } from './primitives/shadow_eval.ts'

// Serialization.
export { normalize_descriptor, STABLE_DESCRIPTOR_KEYS } from './serialization/describe.ts'
export {
  descriptor_to_json,
  descriptor_to_yaml,
  json_to_descriptor,
  yaml_to_descriptor,
} from './serialization/yaml.ts'
export { STEP_DESCRIPTOR_SCHEMA } from './serialization/step_descriptor_schema.ts'
export {
  default_hydration_registry,
  hydrate,
  type HydrationFactory,
  type HydrationRegistry,
} from './serialization/hydrate.ts'
