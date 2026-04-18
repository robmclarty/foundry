// Shared provider-event fixtures. These define the canonical shape of the
// ProviderEvent stream a harness is expected to emit for a given
// InvokeRequest. The mock harness uses them today; Phase 2's Claude Code
// harness imports the same fixtures so both harnesses are proven to emit
// the same variants in the same order for a matched input.
//
// A fixture is three things bound together: the `InvokeRequest` the
// harness receives, the ordered `ProviderEvent[]` stream it must emit
// through `ctx.emit`, and the final `output` string. Tests compare their
// observed streams against `fixture.events` verbatim, including ordering.

import type { InvokeRequest, ProviderEvent } from 'foundry-core'

/**
 * Bundle of inputs and expected outputs pinning the event-shape contract
 * across harnesses. Any harness running against a fixture's
 * `InvokeRequest` must emit `events` in the listed order and produce
 * `output` (or a reasonable equivalent — the output shape is informative,
 * the event stream is the contract).
 *
 * @example
 * const f: ProviderEventFixture = BASIC_ECHO_FIXTURE
 * const observed: ProviderEvent[] = []
 * await harness.execute(
 *   { agent_id: 'x', ...f.request },
 *   make_context({ emit: (e) => e.type === 'provider' && observed.push(e.event) }),
 * )
 * expect(observed.map((e) => e.type)).toEqual(f.events.map((e) => e.type))
 */
export type ProviderEventFixture = {
  readonly name: string
  readonly request: InvokeRequest
  readonly events: readonly ProviderEvent[]
  readonly output: string
}

/**
 * Single-turn echo: system prompt, one-chunk stream, one stop, one usage
 * report. The canonical "simplest agent turn" shape. This is the fixture
 * Phase 2's Claude Code harness reproduces to prove parity with the
 * mock harness.
 *
 * @example
 * const mock = make_mock_harness({
 *   responses: [{
 *     match: BASIC_ECHO_FIXTURE.request.input as string,
 *     output: BASIC_ECHO_FIXTURE.output,
 *     events: BASIC_ECHO_FIXTURE.events,
 *   }],
 * })
 */
export const BASIC_ECHO_FIXTURE: ProviderEventFixture = {
  name: 'basic_echo',
  request: {
    model: 'test-model',
    system: 'You echo your input.',
    input: 'hello world',
  },
  events: [
    { type: 'message_start' },
    { type: 'content_block_delta', text: 'hello' },
    { type: 'content_block_delta', text: ' ' },
    { type: 'content_block_delta', text: 'world' },
    { type: 'message_stop', reason: 'end_turn' },
    { type: 'usage', tokens: 10 },
  ],
  output: 'hello world',
}

/**
 * The `InvokeRequest` half of {@link BASIC_ECHO_FIXTURE}. Exported
 * separately so harness tests can match on input without pulling in the
 * full fixture bundle.
 *
 * @example
 * const match: InvokeRequest = BASIC_ECHO_INVOKE
 */
export const BASIC_ECHO_INVOKE: InvokeRequest = BASIC_ECHO_FIXTURE.request

/**
 * All shared fixtures in one array. New fixtures append here; both the
 * mock-harness suite and the claude-code suite iterate over `FIXTURES`
 * to assert parity.
 *
 * @example
 * for (const f of FIXTURES) {
 *   await assert_event_parity(harness, f)
 * }
 */
export const FIXTURES: readonly ProviderEventFixture[] = [BASIC_ECHO_FIXTURE]
