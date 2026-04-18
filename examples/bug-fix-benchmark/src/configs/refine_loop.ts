// Refine-loop config: propose a fix, run the test, if it fails feed the
// failure output back to the agent and try again up to `MAX_ITERATIONS`
// times. Uses `refine_loop` from workflows-standard; convergence is
// decided by running the oracle, so the loop terminates as soon as the
// test passes.

import {
  agent,
  sequence,
  step,
  type Step,
} from 'foundry-core'
import { refine_loop } from 'workflows-standard'
import type { Fixture } from '../fixtures.ts'
import { apply_and_test, type OracleResult } from '../oracle.ts'
import { SYSTEM_PROMPT, build_propose_text, build_refine_text } from '../prompts.ts'
import type { ConfigBuildOptions } from './single_agent.ts'

export const MAX_ITERATIONS = 3

type FixDraft = {
  readonly source: string
  readonly last_test: OracleResult
}

export const build_refine_loop_3 = (
  fixture: Fixture,
  opts: ConfigBuildOptions
): Step<string, string> => {
  const propose_format = step<string, string>(
    `rl_propose_format_${fixture.name}`,
    async () => build_propose_text(fixture)
  )
  const propose_agent = agent<string, string>({
    id: `rl_proposer_${fixture.name}`,
    harness: opts.harness,
    model: opts.model,
    system: SYSTEM_PROMPT,
  })
  const wrap_initial = step<string, FixDraft>(
    `rl_wrap_initial_${fixture.name}`,
    async (src) => ({
      source: src,
      last_test: await apply_and_test(src, fixture.test_source),
    })
  )
  const initial = sequence<string, FixDraft>(
    `rl_initial_${fixture.name}`,
    [propose_format, propose_agent, wrap_initial]
  )

  const refine_format = step<FixDraft, string>(
    `rl_refine_format_${fixture.name}`,
    async (draft) => build_refine_text(fixture, draft.source, draft.last_test.stdout)
  )
  const refine_agent = agent<string, string>({
    id: `rl_refiner_${fixture.name}`,
    harness: opts.harness,
    model: opts.model,
    system: SYSTEM_PROMPT,
  })
  const wrap_refined = step<string, FixDraft>(
    `rl_wrap_refined_${fixture.name}`,
    async (src) => ({
      source: src,
      last_test: await apply_and_test(src, fixture.test_source),
    })
  )
  const refiner = sequence<FixDraft, FixDraft>(
    `rl_refiner_${fixture.name}`,
    [refine_format, refine_agent, wrap_refined]
  )

  const loop = refine_loop<string, FixDraft>(`refine_loop_${fixture.name}`, {
    initial,
    refiner,
    converged: (draft) => draft.last_test.pass,
    max_iterations: MAX_ITERATIONS,
  })

  const unwrap = step<FixDraft, string>(
    `rl_unwrap_${fixture.name}`,
    async (draft) => draft.source
  )
  return sequence<string, string>(
    `refine_loop_top_${fixture.name}`,
    [loop, unwrap]
  )
}
