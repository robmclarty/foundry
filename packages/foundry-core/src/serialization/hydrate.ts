// Hydrate a StepDescriptor back into a runnable Step. A HydrationRegistry
// maps kind+primitive combinations to constructors; the default registry
// covers every primitive shipped in foundry-core. Unknown kinds surface
// a `SchemaViolation` with a message naming the missing kind.

import type { Step, StepDescriptor } from '../types.ts'
import type { Result } from '../result.ts'
import { err, ok } from '../result.ts'
import { schema_violation } from '../errors.ts'
import { any_schema } from '../schema/schema.ts'
import { harness_name } from '../brands.ts'
import { step } from '../primitives/step.ts'
import { agent } from '../primitives/agent.ts'
import { sequence } from '../primitives/sequence.ts'
import { parallel } from '../primitives/parallel.ts'
import { branch } from '../primitives/branch.ts'
import { loop } from '../primitives/loop.ts'
import { map } from '../primitives/map.ts'
import { with_feedback } from '../primitives/with_feedback.ts'
import { checkpoint } from '../primitives/checkpoint.ts'
import { passthrough } from '../primitives/passthrough.ts'
import { shadow_eval } from '../primitives/shadow_eval.ts'

/**
 * A factory entry in the {@link HydrationRegistry}. Takes a descriptor and
 * the full registry (so it can recurse into children) and returns the
 * hydrated Step as a Result.
 *
 * @example
 * const custom: HydrationFactory = (desc, _reg) =>
 *   ok(my_primitive(desc.id) as Step<unknown, unknown>)
 */
export type HydrationFactory = (
  desc: StepDescriptor,
  registry: HydrationRegistry
) => Result<Step<unknown, unknown>>

/**
 * Lookup tables consumed by {@link hydrate}. `factories` maps a
 * `config.primitive` (or the `kind`) to a constructor; `script_impls`
 * provides the concrete bodies for leaf `script` descriptors because the
 * body is user code that cannot be serialized.
 *
 * @example
 * const registry: HydrationRegistry = default_hydration_registry({
 *   script_impls: { uppercase: async (s) => String(s).toUpperCase() },
 * })
 */
export type HydrationRegistry = {
  readonly factories: Readonly<Record<string, HydrationFactory>>
  readonly script_impls: Readonly<
    Record<string, (input: unknown, ctx: unknown) => Promise<unknown>>
  >
}

/** Look up the factory key for a descriptor. */
const factory_key_for = (desc: StepDescriptor): string => {
  const prim = (desc.config as { primitive?: string }).primitive
  if (prim !== undefined && prim !== '') return prim
  return desc.kind
}

type ChildrenStepConstructor = (
  id: string,
  steps: readonly Step<unknown, unknown>[]
) => Step<unknown, unknown>

// Hydration yields `Step<unknown, unknown>` but primitives like
// `with_feedback` and `shadow_eval` declare narrower input/output slots.
// The runtime input_schema on each child catches any shape mismatch at
// call time; TypeScript can't see that because `Schema<T>` is covariant
// in T. Concentrating the narrow here keeps the unsafe surface at one
// named boundary instead of scattered `as` casts.
const narrow_hydrated_step = <I, O>(s: Step<unknown, unknown>): Step<I, O> =>
  // oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
  s as unknown as Step<I, O>

const hydrate_children = (
  desc: StepDescriptor,
  reg: HydrationRegistry
): Result<Step<unknown, unknown>[]> => {
  const steps: Step<unknown, unknown>[] = []
  for (const child of desc.children ?? []) {
    const r = hydrate(child, reg)
    if (!r.ok) return r
    steps.push(r.value)
  }
  return ok(steps)
}

const hydrate_children_factory =
  (ctor: ChildrenStepConstructor): HydrationFactory =>
  (desc, reg) => {
    const r = hydrate_children(desc, reg)
    if (!r.ok) return r
    return ok(ctor(desc.id, r.value))
  }

/**
 * Build a HydrationRegistry that covers every primitive in foundry-core.
 * Callers layering in additional primitives pass their own factories
 * through the `factories` field.
 *
 * @example
 * const registry = default_hydration_registry({
 *   factories: { my_custom: (desc) => ok(my_factory(desc)) },
 * })
 */
export const default_hydration_registry = (
  extras: Partial<HydrationRegistry> = {}
): HydrationRegistry => {
  const factories: Record<string, HydrationFactory> = {
    passthrough: (desc) => ok(passthrough(desc.id)),
    checkpoint: (desc) => ok(checkpoint(desc.id)),
    sequence: hydrate_children_factory((id, steps) => sequence(id, steps)),
    parallel: hydrate_children_factory((id, steps) => parallel(id, steps)),
    branch: (desc, reg) => {
      const arm_ids = (desc.config as { arm_ids?: string[] }).arm_ids ?? []
      const has_fallback = Boolean((desc.config as { has_fallback?: boolean }).has_fallback)
      const children_r = hydrate_children(desc, reg)
      if (!children_r.ok) return children_r
      const steps = children_r.value
      const arms = arm_ids.flatMap((aid, i) => {
        const body = steps[i]
        if (body === undefined) return []
        return [{ id: aid, when: () => false, body }]
      })
      const fallback = has_fallback ? steps[steps.length - 1] : undefined
      return ok(branch(desc.id, arms, fallback))
    },
    loop: (desc, reg) => {
      const body_desc = desc.children?.[0]
      if (!body_desc) {
        return err(
          schema_violation({
            step_id: desc.id,
            phase: 'run',
            schema_name: 'hydrate.loop',
            issues: [{ path: ['children'], message: 'loop descriptor is missing its body' }],
          })
        )
      }
      const body_r = hydrate(body_desc, reg)
      if (!body_r.ok) return body_r
      const max_iterations = (desc.config as { max_iterations?: number }).max_iterations ?? 1
      return ok(
        loop(desc.id, {
          cond: () => false,
          body: body_r.value,
          max_iterations,
        })
      )
    },
    map: (desc, reg) => {
      const body_desc = desc.children?.[0]
      if (!body_desc) {
        return err(
          schema_violation({
            step_id: desc.id,
            phase: 'run',
            schema_name: 'hydrate.map',
            issues: [{ path: ['children'], message: 'map descriptor is missing its body' }],
          })
        )
      }
      const body_r = hydrate(body_desc, reg)
      if (!body_r.ok) return body_r
      return ok(
        map(desc.id, {
          over: () => [],
          body: body_r.value,
        })
      )
    },
    with_feedback: (desc, reg) => {
      const worker_desc = desc.children?.[0]
      const eval_desc = desc.children?.[1]
      if (!worker_desc || !eval_desc) {
        return err(
          schema_violation({
            step_id: desc.id,
            phase: 'run',
            schema_name: 'hydrate.with_feedback',
            issues: [{ path: ['children'], message: 'with_feedback needs worker + evaluator children' }],
          })
        )
      }
      const worker_r = hydrate(worker_desc, reg)
      if (!worker_r.ok) return worker_r
      const eval_r = hydrate(eval_desc, reg)
      if (!eval_r.ok) return eval_r
      const max_retries = (desc.config as { max_retries?: number }).max_retries ?? 1
      return ok(
        with_feedback(desc.id, {
          worker: narrow_hydrated_step(worker_r.value),
          evaluator: narrow_hydrated_step(eval_r.value),
          max_retries,
        })
      )
    },
    shadow_eval: (desc, reg) => {
      const main_desc = desc.children?.[0]
      const judge_desc = desc.children?.[1]
      if (!main_desc || !judge_desc) {
        return err(
          schema_violation({
            step_id: desc.id,
            phase: 'run',
            schema_name: 'hydrate.shadow_eval',
            issues: [{ path: ['children'], message: 'shadow_eval needs main + judge children' }],
          })
        )
      }
      const main_r = hydrate(main_desc, reg)
      if (!main_r.ok) return main_r
      const judge_r = hydrate(judge_desc, reg)
      if (!judge_r.ok) return judge_r
      const checkpoint_id = (desc.config as { checkpoint_id?: string }).checkpoint_id
      return ok(
        shadow_eval(desc.id, {
          main: main_r.value,
          judge: narrow_hydrated_step(judge_r.value),
          ...(checkpoint_id !== undefined ? { checkpoint_id } : {}),
        })
      )
    },
    agent: (desc) => {
      const cfg = desc.config as {
        harness?: string
        model?: string
        system?: string
      }
      if (cfg.harness === undefined || cfg.harness === '' || cfg.model === undefined || cfg.model === '') {
        return err(
          schema_violation({
            step_id: desc.id,
            phase: 'run',
            schema_name: 'hydrate.agent',
            issues: [
              { path: ['config', 'harness'], message: 'missing harness' },
              { path: ['config', 'model'], message: 'missing model' },
            ],
          })
        )
      }
      return ok(
        agent({
          id: desc.id,
          harness: harness_name(cfg.harness),
          model: cfg.model,
          system: cfg.system ?? '',
          input_schema: any_schema(desc.id + '.in'),
          output_schema: any_schema(desc.id + '.out'),
        })
      )
    },
    script: (desc, reg) => {
      const impl = reg.script_impls[desc.id]
      if (!impl) {
        return err(
          schema_violation({
            step_id: desc.id,
            phase: 'run',
            schema_name: 'hydrate.script',
            issues: [
              {
                path: ['script_impls'],
                message: `no script_impl registered for id "${desc.id}"`,
              },
            ],
          })
        )
      }
      return ok(step(desc.id, async (input, ctx) => impl(input, ctx)))
    },
    ...extras.factories,
  }
  return { factories, script_impls: extras.script_impls ?? {} }
}

/**
 * Reverse of `describe`. Given a descriptor and a registry, return a
 * Step that, when described, is deep-equal to the original descriptor.
 *
 * @example
 * const desc = my_step.describe()
 * const hydrated = hydrate(desc, default_hydration_registry())
 * // if (hydrated.ok) assert.deepEqual(hydrated.value.describe(), desc)
 */
export const hydrate = (
  desc: StepDescriptor,
  registry: HydrationRegistry
): Result<Step<unknown, unknown>> => {
  const key = factory_key_for(desc)
  const factory = registry.factories[key]
  if (!factory) {
    return err(
      schema_violation({
        step_id: desc.id,
        phase: 'run',
        schema_name: 'hydrate',
        issues: [
          {
            path: ['kind'],
            message: `unknown kind "${key}" for descriptor id "${desc.id}"`,
          },
        ],
      })
    )
  }
  return factory(desc, registry)
}
