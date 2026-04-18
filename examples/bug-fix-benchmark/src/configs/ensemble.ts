// Ensemble config: three specialists each propose a fix, a synthesizer
// agent merges/picks. Uses `ensemble` from workflows-standard in free-form
// mode — the synthesizer consumes the joined specialist output as a plain
// string, so its prompt can tell the model to pick or merge.

import {
  agent,
  sequence,
  step,
  type Step,
} from 'foundry-core'
import { ensemble } from 'workflows-standard'
import type { Fixture } from '../fixtures.ts'
import { SYSTEM_PROMPT, build_propose_text, build_synth_text } from '../prompts.ts'
import type { ConfigBuildOptions } from './single_agent.ts'

const SPECIALIST_COUNT = 3

export const build_ensemble_3 = (
  fixture: Fixture,
  opts: ConfigBuildOptions
): Step<string, string> => {
  const specialists: Step<string, string>[] = []
  for (let i = 1; i <= SPECIALIST_COUNT; i += 1) {
    const format = step<string, string>(
      `es_format_${fixture.name}_${i}`,
      async () => build_propose_text(fixture)
    )
    const ag = agent<string, string>({
      id: `es_proposer_${fixture.name}_${i}`,
      harness: opts.harness,
      model: opts.model,
      system: SYSTEM_PROMPT,
    })
    specialists.push(
      sequence<string, string>(`es_specialist_${fixture.name}_${i}`, [format, ag])
    )
  }

  const synth_format = step<string, string>(
    `es_synth_format_${fixture.name}`,
    async (joined) => build_synth_text(fixture, joined)
  )
  const synth_agent = agent<string, string>({
    id: `es_synthesizer_${fixture.name}`,
    harness: opts.harness,
    model: opts.model,
    system: SYSTEM_PROMPT,
  })
  const synthesizer = sequence<string, string>(
    `es_synth_${fixture.name}`,
    [synth_format, synth_agent]
  )

  return ensemble<string, string, string>(`ensemble_${fixture.name}`, {
    specialists,
    mode: 'free_form',
    synthesizer,
  })
}
