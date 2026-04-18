// Prompt-builders shared by all three configs. Each builder prefixes the
// string with a tag like `PROPOSE[<fixture>]`, `REFINE[<fixture>]`, or
// `SYNTH[<fixture>]` so the mock harness can route by substring match and
// the live harness still sees a clean, human-legible instruction.

import type { Fixture } from './fixtures.ts'

export const SYSTEM_PROMPT =
  'You fix bugs in JavaScript modules. Output ONLY the entire fixed source file as plain text. Do not include commentary, markdown, or code fences.'

export const build_propose_text = (fixture: Fixture): string =>
  `PROPOSE[${fixture.name}]
Failing source (fix.mjs):
${fixture.buggy_source}
Test file (test.mjs, imports from ./fix.mjs):
${fixture.test_source}
Reply with the entire fixed contents of fix.mjs only.`

export const build_refine_text = (
  fixture: Fixture,
  prior_source: string,
  prior_stdout: string
): string =>
  `REFINE[${fixture.name}]
Your previous attempt did not pass. Test output:
${prior_stdout}
Previous source:
${prior_source}
Test file (unchanged):
${fixture.test_source}
Reply with the entire fixed contents of fix.mjs only.`

export const build_synth_text = (fixture: Fixture, joined_proposals: string): string =>
  `SYNTH[${fixture.name}]
Three candidate fixes were produced for the same bug. Pick or merge them
into one that passes the test.

Output rules (non-negotiable):
- Reply with the final fix.mjs contents ONLY.
- No preamble ("All three are identical...", "Candidate N is best..."), no trailing commentary, no ranking.
- If you must record reasoning, put it in a JS comment inside the file.
- No markdown, no code fences.

Test file:
${fixture.test_source}
Candidates:
${joined_proposals}`
