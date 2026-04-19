// Prompt-builders shared by all three configs. Each builder prefixes the
// string with a tag like `PROPOSE[<fixture>]`, `REFINE[<fixture>]`,
// `CRITIQUE[<fixture>]`, or `SYNTH[<fixture>]` so the mock harness can
// route by substring match and the live harness still sees a clean,
// human-legible instruction.

import type { Fixture } from './fixtures.ts'

export const SYSTEM_PROMPT =
  'You fix bugs in JavaScript modules. Output ONLY the entire fixed source file as plain text. Do not include commentary, markdown, or code fences.'

export const CRITIC_SYSTEM_PROMPT =
  'You are a hostile code reviewer adversarial to the builder. Every fix you review is guilty until proven innocent. Your job is to break the code — find inputs and scenarios where it misbehaves, especially ones the provided test file does NOT cover. Hunt for: off-by-one errors; empty/null/undefined/NaN inputs; Unicode and whitespace edge cases; prototype-pollution keys like __proto__ and constructor; input mutation; silent failures that should throw or return a sentinel; floating-point precision; integer overflow; async re-entrancy when a handler re-emits the same event synchronously; missing timer or promise cleanup; wrong comparison operators (< vs <=, == vs ===); type-coercion surprises; array holes; and cases where the passing test file is narrower than the problem statement. If the tests only cover the happy path, assume the code is exploiting that gap.\n\nRespond in this exact format, no preamble:\nVERDICT: ACCEPT\nor\nVERDICT: REJECT\nREASONS:\n- <one specific complaint per line, with a concrete failing input when you can name one>\n- <...>\n\nDefault to REJECT. "Looks fine" and "matches the tests" are NOT reasons to accept. Only ACCEPT if you actively tried to construct an adversarial input and could not.'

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
  prior_stdout: string,
  critic_reasons: string
): string =>
  `REFINE[${fixture.name}]
Your previous attempt is not good enough. Address BOTH of the feedback sources below.
Test output (passing if exit 0 — but a hostile critic has also reviewed your code):
${prior_stdout}
Critic review (the critic is trying to break your code; take the complaints seriously):
${critic_reasons}
Previous source:
${prior_source}
Test file (unchanged):
${fixture.test_source}
Reply with the entire fixed contents of fix.mjs only. Keep the tests passing AND close the holes the critic pointed out.`

export const build_critique_text = (
  fixture: Fixture,
  source: string,
  prior_stdout: string
): string =>
  `CRITIQUE[${fixture.name}]
Proposed fix:
${source}
Test file (what currently runs — tests may be narrower than the problem statement):
${fixture.test_source}
Latest test output (passing if exit 0):
${prior_stdout}
Break this code. Output VERDICT and REASONS as specified in your system prompt.`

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
