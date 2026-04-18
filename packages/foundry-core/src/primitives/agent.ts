// `agent(config)` — leaf agent primitive. The harness is resolved from
// `ctx.harnesses` at run time; requesting a harness name that is not
// registered surfaces a typed `HarnessUnavailable`. Capabilities declared
// on the agent that the resolved harness does not support also surface
// `HarnessUnavailable`.

import type { Agent, AgentExecutionConfig, Context, StepDescriptor } from '../types.ts'
import type { Result } from '../result.ts'
import { err, ok } from '../result.ts'
import { step_id, type HarnessName } from '../brands.ts'
import { any_schema, type Schema } from '../schema/schema.ts'
import type { BudgetLimit, CapabilityRequest, Tool } from '../types.ts'
import { harness_unavailable } from '../errors.ts'

/**
 * Declarative configuration passed to {@link agent}. Only `id`, `harness`,
 * `model`, and `system` are required; the rest default sensibly.
 *
 * @example
 * const cfg: AgentFactoryConfig<string, string> = {
 *   id: 'summarize',
 *   harness: harness_name('mock'),
 *   model: 'mock-small',
 *   system: 'Summarize the input.',
 * }
 */
export type AgentFactoryConfig<I, O> = {
  readonly id: string
  readonly harness: HarnessName
  readonly model: string
  readonly system: string | ((input: I, ctx: Context) => string)
  readonly input_schema?: Schema<I>
  readonly output_schema?: Schema<O>
  readonly tools?: readonly Tool[]
  readonly capabilities?: CapabilityRequest
  readonly budget?: BudgetLimit
}

/**
 * Build an Agent leaf Step. The step resolves its harness at run time
 * (not at construction), so the same workflow value can be run against
 * the mock harness in tests and the claude-code harness in production.
 *
 * @example
 * const summarizer = agent<string, string>({
 *   id: 'summarize',
 *   harness: harness_name('mock'),
 *   model: 'mock-small',
 *   system: 'Summarize the user input in one sentence.',
 * })
 */
export const agent = <I = unknown, O = unknown>(
  config: AgentFactoryConfig<I, O>
): Agent<I, O> => {
  const input_schema = (config.input_schema ?? any_schema<I>(`${config.id}.in`)) as Schema<I>
  const output_schema = (config.output_schema ?? any_schema<O>(`${config.id}.out`)) as Schema<O>
  const agent_step: Agent<I, O> = {
    id: step_id(config.id),
    kind: 'agent',
    harness: config.harness,
    model: config.model,
    system: config.system,
    ...(config.tools ? { tools: config.tools } : {}),
    ...(config.capabilities ? { capabilities: config.capabilities } : {}),
    ...(config.budget ? { budget: config.budget } : {}),
    input_schema,
    output_schema,
    describe: (): StepDescriptor => ({
      id: config.id,
      kind: 'agent',
      input_schema: input_schema.to_json_schema(),
      output_schema: output_schema.to_json_schema(),
      config: {
        primitive: 'agent',
        harness: config.harness,
        model: config.model,
        system: typeof config.system === 'string' ? config.system : '<fn>',
        capabilities: config.capabilities ?? {},
        budget: config.budget ?? {},
        tools: (config.tools ?? []).map((t) => ({ name: t.name, description: t.description })),
      },
    }),
    run: async (input, ctx): Promise<Result<O>> => {
      const harness = ctx.harnesses.get(config.harness)
      if (!harness) {
        return err(
          harness_unavailable({
            step_id: config.id,
            phase: 'harness_resolution',
            harness: config.harness,
            reason: `harness "${config.harness}" is not registered; add it to the Context or use a different harness`,
          })
        )
      }
      const required_caps: readonly string[] = [
        ...(config.capabilities?.skills?.length ? ['skills'] : []),
        ...(config.capabilities?.subagents?.length ? ['subagents'] : []),
        ...(config.capabilities?.mcp?.length ? ['mcp'] : []),
        ...(config.capabilities?.named_tools?.length ? ['named_tools'] : []),
        ...(config.tools?.length ? ['tools'] : []),
      ]
      for (const cap of required_caps) {
        if (!harness.capabilities.has(cap as never)) {
          return err(
            harness_unavailable({
              step_id: config.id,
              phase: 'harness_resolution',
              harness: config.harness,
              reason: `harness "${config.harness}" does not support capability "${cap}"`,
            })
          )
        }
      }
      const sys = typeof config.system === 'function' ? config.system(input, ctx) : config.system
      const exec_config: AgentExecutionConfig = {
        agent_id: config.id,
        model: config.model,
        system: sys,
        input,
        ...(config.tools ? { tools: config.tools } : {}),
        ...(config.capabilities ? { capabilities: config.capabilities } : {}),
        ...(config.budget ? { budget: config.budget } : {}),
      }
      const r = await harness.execute(exec_config, ctx)
      if (!r.ok) return err(r.error)
      return ok(r.value.output as O)
    },
  }
  return agent_step
}
