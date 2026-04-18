// Single-agent config: one agent sees the failing source + test and emits
// a replacement source file. The baseline the ensemble and refine_loop
// configs are measured against.

import {
  agent,
  sequence,
  step,
  type HarnessName,
  type Step,
} from 'foundry-core'
import type { Fixture } from '../fixtures.ts'
import { SYSTEM_PROMPT, build_propose_text } from '../prompts.ts'

export type ConfigBuildOptions = {
  readonly harness: HarnessName
  readonly model: string
}

export const build_single_agent = (
  fixture: Fixture,
  opts: ConfigBuildOptions
): Step<string, string> => {
  const format = step<string, string>(
    `sa_format_${fixture.name}`,
    async () => build_propose_text(fixture)
  )
  const propose = agent<string, string>({
    id: `sa_propose_${fixture.name}`,
    harness: opts.harness,
    model: opts.model,
    system: SYSTEM_PROMPT,
  })
  return sequence<string, string>(
    `single_agent_${fixture.name}`,
    [format, propose]
  )
}
