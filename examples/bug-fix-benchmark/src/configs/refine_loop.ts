// Refine-loop config: propose a fix, run the test, and have a HOSTILE
// critic agent review the code. Convergence requires BOTH `last_test.pass`
// AND `critic_verdict.accepted` — the critic is antagonistic to the builder
// and tries to find adversarial inputs the tests don't cover, so a first
// proposal that merely satisfies the test file will usually be rejected
// and sent back for another iteration. If the loop exhausts its iteration
// budget without the critic ever accepting, we ship the latest draft
// anyway; the oracle in main.ts remains the source of truth for
// pass/fail, so critic pedantry can't hide a correct solution — it only
// spends more tokens.

import {
  agent,
  run,
  sequence,
  step,
  type Context,
  type Step,
} from 'foundry-core'
import { refine_loop } from 'workflows-standard'
import type { Fixture } from '../fixtures.ts'
import { apply_and_test, type OracleResult } from '../oracle.ts'
import {
  CRITIC_SYSTEM_PROMPT,
  SYSTEM_PROMPT,
  build_critique_text,
  build_propose_text,
  build_refine_text,
} from '../prompts.ts'
import type { ConfigBuildOptions } from './single_agent.ts'

export const MAX_ITERATIONS = 3

type CriticVerdict = {
  readonly accepted: boolean
  readonly reasons: string
}

type FixDraft = {
  readonly source: string
  readonly last_test: OracleResult
  readonly critic_verdict: CriticVerdict
}

const parse_verdict = (raw: string): CriticVerdict => {
  const match = raw.match(/VERDICT:\s*(ACCEPT|REJECT)/i)
  const accepted = match?.[1]?.toUpperCase() === 'ACCEPT'
  return { accepted, reasons: raw.trim() }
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
  const critic_agent = agent<string, string>({
    id: `rl_critic_${fixture.name}`,
    harness: opts.harness,
    model: opts.model,
    system: CRITIC_SYSTEM_PROMPT,
  })

  const test_and_critique = async (src: string, ctx: Context): Promise<FixDraft> => {
    const last_test = await apply_and_test(src, fixture.test_source)
    const prompt = build_critique_text(fixture, src, last_test.stdout)
    const r = await run(critic_agent, prompt, ctx)
    // If the critic itself errors out (harness unavailable, etc.), don't
    // use that as a reason to block convergence — treat it as ACCEPT so
    // infra flakiness doesn't masquerade as code-quality pressure.
    const critic_verdict: CriticVerdict = r.ok
      ? parse_verdict(r.value)
      : { accepted: true, reasons: `critic_unavailable: ${r.error.kind}` }
    return { source: src, last_test, critic_verdict }
  }

  const wrap_initial = step<string, FixDraft>(
    `rl_wrap_initial_${fixture.name}`,
    async (src, ctx) => test_and_critique(src, ctx)
  )
  const initial = sequence<string, FixDraft>(
    `rl_initial_${fixture.name}`,
    [propose_format, propose_agent, wrap_initial]
  )

  const refine_format = step<FixDraft, string>(
    `rl_refine_format_${fixture.name}`,
    async (draft) =>
      build_refine_text(
        fixture,
        draft.source,
        draft.last_test.stdout,
        draft.critic_verdict.reasons
      )
  )
  const refine_agent = agent<string, string>({
    id: `rl_refiner_${fixture.name}`,
    harness: opts.harness,
    model: opts.model,
    system: SYSTEM_PROMPT,
  })
  const wrap_refined = step<string, FixDraft>(
    `rl_wrap_refined_${fixture.name}`,
    async (src, ctx) => test_and_critique(src, ctx)
  )
  const refiner = sequence<FixDraft, FixDraft>(
    `rl_refiner_${fixture.name}`,
    [refine_format, refine_agent, wrap_refined]
  )

  const loop = refine_loop<string, FixDraft>(`refine_loop_${fixture.name}`, {
    initial,
    refiner,
    converged: (draft, iteration) => {
      if (draft.last_test.pass && draft.critic_verdict.accepted) return true
      // Budget exhausted: ship whatever we have and let the oracle decide.
      if (iteration >= MAX_ITERATIONS) return true
      return false
    },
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
