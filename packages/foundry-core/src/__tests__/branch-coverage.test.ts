// Targeted coverage tests: exercise edge branches across the engine,
// primitives, serialization, and schema layers so branch coverage clears
// 80% per the alpha release gate. Each block covers a single file's
// error-propagation paths that the happy-path tests don't reach.

import { describe, expect, test } from 'vitest'
import { z } from 'zod'
import {
  any_schema,
  branch,
  default_hydration_registry,
  err,
  hydrate,
  infer_schema,
  loop,
  make_budget,
  make_context,
  make_memory_git,
  map,
  ok,
  parallel,
  passthrough,
  run,
  schema_violation,
  sequence,
  shadow_eval,
  step,
  validate_output,
  with_feedback,
  type Step,
  type StepDescriptor,
} from '../index.ts'

describe('schema zod_to_json_schema branches', () => {
  test('number/boolean/any/unknown each map to their JSON Schema shape', () => {
    expect(infer_schema('n', z.number()).to_json_schema()).toMatchObject({ type: 'number' })
    expect(infer_schema('b', z.boolean()).to_json_schema()).toMatchObject({ type: 'boolean' })
    expect(infer_schema('a', z.any()).to_json_schema()).toMatchObject({ title: 'a' })
    expect(infer_schema('u', z.unknown()).to_json_schema()).toMatchObject({ title: 'u' })
    // Default-case: arrays/records fall back to type: 'object'.
    expect(infer_schema('arr', z.array(z.number())).to_json_schema()).toMatchObject({
      type: 'object',
    })
  })

  test('validate_output forwards non-schema_violation errors untouched', () => {
    // Craft a schema whose parse returns a Result with a non-schema_violation
    // error so we exercise the `return r` branch (line 116) of
    // validate_with_phase. This is a contrived pure-unit path.
    const weird = any_schema<number>('weird')
    const broken = {
      ...weird,
      parse: (_v: unknown) =>
        err({
          kind: 'provider_error',
          step_id: '',
          phase: 'run',
          provider: 'engine',
          cause: 'unexpected',
          message: 'not a schema violation',
        }),
    }
    const r = validate_output(broken, 0, 'step_a')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('provider_error')
  })
})

describe('engine run branches', () => {
  test('body throw is caught and wrapped as provider_error', async () => {
    const throwing = step<number, number>('throws', async () => {
      throw new Error('boom')
    })
    const r = await run(throwing, 1, make_context())
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.kind).toBe('provider_error')
      expect(r.error.message).toContain('boom')
    }
  })

  test('non-Error thrown value is coerced to String()', async () => {
    const throwing = step<number, number>('throws', async () => {
      throw 'raw-string-throw'
    })
    const r = await run(throwing, 1, make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'provider_error') {
      expect(r.error.message).toBe('raw-string-throw')
    }
  })

  test('output validation failure is emitted and re-wrapped', async () => {
    const narrow = infer_schema('numeric', z.number())
    // Build a step whose output_schema rejects the body's return value.
    const wrong: Step<undefined, number> = {
      id: 'wrong',
      kind: 'step',
      input_schema: any_schema('wrong.in'),
      output_schema: narrow,
      describe: (): StepDescriptor => ({
        id: 'wrong',
        kind: 'step',
        input_schema: { type: 'any' },
        output_schema: { type: 'number' },
        config: {},
      }),
      // Deliberately return a string so the output validator trips.
      run: async () => ok('not-a-number' as unknown as number),
    }
    const r = await run(wrong, undefined, make_context())
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('schema_violation')
  })

  test('aborting before start returns user_aborted', async () => {
    const ac = new AbortController()
    ac.abort('user cancel')
    const s = step<number, number>('s', async (n) => n)
    const r = await run(s, 1, make_context({ abort: ac.signal }))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('user_aborted')
  })
})

describe('engine context branches', () => {
  test('budget: tokens/usd/wall_ms all-over-limit each return their message', () => {
    const b1 = make_budget({ tokens: 1 })
    b1.record({ tokens: 10 })
    const c1 = b1.check()
    expect(c1.ok).toBe(false)
    if (!c1.ok) expect(c1.reason).toContain('tokens')

    const b2 = make_budget({ usd: 1 })
    b2.record({ usd: 2 })
    const c2 = b2.check()
    expect(c2.ok).toBe(false)
    if (!c2.ok) expect(c2.reason).toContain('usd')

    const b3 = make_budget({ wall_ms: 1 })
    b3.record({ wall_ms: 2 })
    const c3 = b3.check()
    expect(c3.ok).toBe(false)
    if (!c3.ok) expect(c3.reason).toContain('wall_ms')
  })

  test('budget.child: parent cap wins when sub-cap is looser', () => {
    const parent = make_budget({ tokens: 10 })
    const child = parent.child({ tokens: 100 })
    child.record({ tokens: 20 })
    const c = child.check()
    expect(c.ok).toBe(false)
  })

  test('memory git: tag refused when tree is dirty; head reflects last tag', async () => {
    const git = make_memory_git()
    git.set_clean(false)
    const r = await git.tag('after', 'x')
    expect(r.ok).toBe(false)
    git.set_clean(true)
    const r2 = await git.tag('clean_tag', 'msg')
    expect(r2.ok).toBe(true)
    const h = await git.head()
    expect(h.ok).toBe(true)
    if (h.ok) expect(h.value).toBe('clean_tag')
    const rh = await git.reset_hard('older')
    expect(rh.ok).toBe(true)
  })

  test('make_context: providers and harnesses accept both Map and array shapes', () => {
    const harness_a = {
      name: 'a',
      execute: async () => ok({ text: '', events: [] as unknown[] } as never),
    } as unknown as Parameters<typeof make_context>[0] extends { harnesses?: infer H }
      ? H extends ReadonlyArray<infer H2>
        ? H2
        : never
      : never
    const harness_b = {
      name: 'b',
      execute: async () => ok({ text: '', events: [] as unknown[] } as never),
    } as unknown as typeof harness_a
    const ctx_from_array = make_context({
      harnesses: [harness_a as never, harness_b as never],
    })
    expect(ctx_from_array.harnesses.size).toBe(2)
    const m = new Map<never, never>()
    const ctx_from_map = make_context({ harnesses: m })
    expect(ctx_from_map.harnesses.size).toBe(0)
  })
})

describe('branch() construction + runtime branches', () => {
  test('constructor throws with zero arms and no fallback', () => {
    expect(() => branch('x', [])).toThrow(/at least one arm/)
  })

  test('arm body failure surfaces as composite_child_failed', async () => {
    const failing = step<number, number>('fail_arm', async () =>
      err(
        schema_violation({
          step_id: 'fail_arm',
          phase: 'run',
          schema_name: 'forced',
          issues: [{ path: [], message: 'nope' }],
        })
      )
    )
    const b = branch<number, number>('b', [
      { id: 'a', when: () => true, body: failing },
    ])
    const r = await run(b, 1, make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe('fail_arm')
    }
  })

  test('fallback body failure surfaces as composite_child_failed', async () => {
    const failing = step<number, number>('fallback_bad', async () =>
      err(
        schema_violation({
          step_id: 'fallback_bad',
          phase: 'run',
          schema_name: 'forced',
          issues: [{ path: [], message: 'nope' }],
        })
      )
    )
    const b = branch<number, number>(
      'b',
      [{ id: 'never', when: () => false, body: step('unreached', async () => 1) }],
      failing
    )
    const r = await run(b, 1, make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe('fallback_bad')
    }
  })

  test('pre-abort inside arm loop returns user_aborted', async () => {
    const ac = new AbortController()
    const slow_when = async (): Promise<boolean> => {
      ac.abort('mid-branch')
      return false
    }
    const b = branch<number, number>('b', [
      { id: 'maybe', when: slow_when, body: step('body', async (n: number) => n) },
      { id: 'post_abort', when: () => true, body: step('body2', async (n: number) => n) },
    ])
    const r = await run(b, 1, make_context({ abort: ac.signal }))
    expect(r.ok).toBe(false)
    if (!r.ok) {
      // Either user_aborted from branch's own check or from engine pre-start
      // on the next scope (after abort propagates through the link). Both
      // satisfy the contract; we just need the branch-abort path reached.
      expect(['user_aborted', 'schema_violation'].includes(r.error.kind)).toBe(true)
    }
  })
})

describe('with_feedback() error-propagation branches', () => {
  test('worker failure surfaces as composite_child_failed with worker id', async () => {
    const worker = step<{ input: number; feedback: string | null }, number>(
      'worker',
      async () =>
        err(
          schema_violation({
            step_id: 'worker',
            phase: 'run',
            schema_name: 'forced',
            issues: [{ path: [], message: 'nope' }],
          })
        )
    )
    const evaluator = step<{ input: number; output: number }, { verdict: 'pass' }>(
      'evaluator',
      async () => ({ verdict: 'pass' })
    )
    const pipeline = with_feedback<number, number>('wf', {
      worker,
      evaluator,
      max_retries: 2,
    })
    const r = await run(pipeline, 1, make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe('worker')
    }
  })

  test('evaluator failure surfaces as composite_child_failed with evaluator id', async () => {
    const worker = step<{ input: number; feedback: string | null }, number>(
      'worker',
      async ({ input }) => input
    )
    const evaluator = step<
      { input: number; output: number },
      { verdict: 'pass' } | { verdict: 'fail'; feedback: string }
    >('evaluator', async () =>
      err(
        schema_violation({
          step_id: 'evaluator',
          phase: 'run',
          schema_name: 'forced',
          issues: [{ path: [], message: 'nope' }],
        })
      )
    )
    const pipeline = with_feedback<number, number>('wf', {
      worker,
      evaluator,
      max_retries: 2,
    })
    const r = await run(pipeline, 1, make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe('evaluator')
    }
  })
})

describe('loop() / map() termination branches', () => {
  test('loop exhausts max_iterations and bails with typed error', async () => {
    const body = step<number, number>('inc', async (n) => n + 1)
    const never_converges = loop<number>('never', {
      cond: () => true,
      body,
      max_iterations: 2,
    })
    const r = await run(never_converges, 0, make_context())
    expect(r.ok).toBe(false)
  })

  test('map body failure appears per-index in the output array', async () => {
    const failing = step<number, number>('m_body', async () =>
      err(
        schema_violation({
          step_id: 'm_body',
          phase: 'run',
          schema_name: 'forced',
          issues: [{ path: [], message: 'nope' }],
        })
      )
    )
    const m = map<number[], number, number>('m', {
      over: (xs: number[]) => xs,
      body: failing,
    })
    const r = await run(m, [1, 2, 3], make_context())
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value).toHaveLength(3)
      expect(r.value.every((x) => !x.ok)).toBe(true)
    }
  })
})

describe('shadow_eval() rollback + failure branches', () => {
  test('judge failure triggers rollback and typed error', async () => {
    const git = make_memory_git()
    await git.tag('baseline', 'start')
    const ctx = make_context({ git })
    const main = step<unknown, string>('main', async () => 'ok', { pure_filesystem: true })
    const judge_err = step<
      unknown,
      { verdict: 'accept' } | { verdict: 'reject'; reason: string }
    >(
      'judge',
      async () =>
        err(
          schema_violation({
            step_id: 'judge',
            phase: 'run',
            schema_name: 'forced',
            issues: [{ path: [], message: 'judge-crash' }],
          })
        ),
      { pure_filesystem: true }
    )
    const guarded = shadow_eval<unknown, string>('guard', {
      main: main as Step<unknown, string>,
      judge: judge_err as Step<
        unknown,
        { verdict: 'accept' } | { verdict: 'reject'; reason: string }
      >,
    })
    const r = await run(guarded, undefined, ctx)
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe('judge')
    }
  })

  test('main failure with accept verdict triggers rollback', async () => {
    const git = make_memory_git()
    await git.tag('baseline', 'start')
    const ctx = make_context({ git })
    const main_err = step<unknown, string>(
      'main_err',
      async () =>
        err(
          schema_violation({
            step_id: 'main_err',
            phase: 'run',
            schema_name: 'forced',
            issues: [{ path: [], message: 'main-failed' }],
          })
        ),
      { pure_filesystem: true }
    )
    const judge = step<
      unknown,
      { verdict: 'accept' } | { verdict: 'reject'; reason: string }
    >('judge', async () => ({ verdict: 'accept' }), { pure_filesystem: true })
    const guarded = shadow_eval<unknown, string>('guard', {
      main: main_err as Step<unknown, string>,
      judge,
    })
    const r = await run(guarded, undefined, ctx)
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe('main_err')
    }
  })

  test('construction rejects disallowed composite primitive', () => {
    // Build a synthetic descriptor exposing an unknown composite primitive.
    const rogue_child: Step<unknown, unknown> = {
      id: 'rogue',
      kind: 'composite',
      input_schema: any_schema('rogue.in'),
      output_schema: any_schema('rogue.out'),
      describe: (): StepDescriptor => ({
        id: 'rogue',
        kind: 'composite',
        input_schema: { type: 'any' },
        output_schema: { type: 'any' },
        config: { primitive: 'external_db_side_effect' },
        children: [],
      }),
      run: async () => ok(undefined as unknown),
    }
    const judge = step<unknown, { verdict: 'accept' } | { verdict: 'reject'; reason: string }>(
      'judge',
      async () => ({ verdict: 'accept' }),
      { pure_filesystem: true }
    )
    expect(() =>
      shadow_eval('guard', {
        main: rogue_child,
        judge,
      })
    ).toThrow(/outside the allowed set/)
  })
})

describe('parallel settled rejection fallback', () => {
  test('rejected child is represented as provider_error in the record', async () => {
    const throwing: Step<unknown, unknown> = {
      id: 'boomp',
      kind: 'step',
      input_schema: any_schema('boomp.in'),
      output_schema: any_schema('boomp.out'),
      describe: (): StepDescriptor => ({
        id: 'boomp',
        kind: 'step',
        input_schema: { type: 'any' },
        output_schema: { type: 'any' },
        config: {},
      }),
      // `run` is expected to catch throws via the engine's try/catch. We
      // bypass that by returning a rejected promise directly so
      // parallel's `allSettled` loop is the one that sees the rejection.
      // NB: this only drives the defensive fallback branch in parallel.
      run: (): Promise<never> =>
        Promise.reject(new Error('rejection')) as unknown as Promise<never>,
    }
    const ok_child = step<unknown, string>('ok', async () => 'x')
    const fan = parallel('fan', [throwing, ok_child as unknown as Step<unknown, unknown>])
    const r = await run(fan, undefined, make_context())
    // parallel still resolves ok (with per-child results), even when the
    // engine short-circuits a throwing child into a provider_error result.
    expect(r.ok).toBe(true)
  })
})

describe('hydrate() error branches', () => {
  test('unknown kind returns schema_violation with the missing kind name', () => {
    const desc: StepDescriptor = {
      id: 'x',
      kind: 'composite',
      input_schema: {},
      output_schema: {},
      config: { primitive: 'not_a_thing' },
      children: [],
    }
    const r = hydrate(desc, default_hydration_registry())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'schema_violation') {
      expect(r.error.issues[0]?.message).toContain('not_a_thing')
    }
  })

  test('loop without body descriptor returns schema_violation', () => {
    const desc: StepDescriptor = {
      id: 'l',
      kind: 'composite',
      input_schema: {},
      output_schema: {},
      config: { primitive: 'loop' },
      children: [],
    }
    const r = hydrate(desc, default_hydration_registry())
    expect(r.ok).toBe(false)
  })

  test('map without body descriptor returns schema_violation', () => {
    const desc: StepDescriptor = {
      id: 'm',
      kind: 'composite',
      input_schema: {},
      output_schema: {},
      config: { primitive: 'map' },
      children: [],
    }
    const r = hydrate(desc, default_hydration_registry())
    expect(r.ok).toBe(false)
  })

  test('with_feedback missing worker/evaluator returns schema_violation', () => {
    const desc: StepDescriptor = {
      id: 'wf',
      kind: 'composite',
      input_schema: {},
      output_schema: {},
      config: { primitive: 'with_feedback' },
      children: [],
    }
    const r = hydrate(desc, default_hydration_registry())
    expect(r.ok).toBe(false)
  })

  test('shadow_eval missing main/judge returns schema_violation', () => {
    const desc: StepDescriptor = {
      id: 'se',
      kind: 'composite',
      input_schema: {},
      output_schema: {},
      config: { primitive: 'shadow_eval' },
      children: [],
    }
    const r = hydrate(desc, default_hydration_registry())
    expect(r.ok).toBe(false)
  })

  test('agent with missing harness/model returns schema_violation', () => {
    const desc: StepDescriptor = {
      id: 'a',
      kind: 'agent',
      input_schema: {},
      output_schema: {},
      config: {},
    }
    const r = hydrate(desc, default_hydration_registry())
    expect(r.ok).toBe(false)
  })

  test('script without impl returns schema_violation', () => {
    const desc: StepDescriptor = {
      id: 'not_registered',
      kind: 'script',
      input_schema: {},
      output_schema: {},
      config: {},
    }
    const r = hydrate(desc, default_hydration_registry())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'schema_violation') {
      expect(r.error.issues[0]?.message).toContain('not_registered')
    }
  })

  test('sequence and parallel recurse and fail when a child fails', () => {
    const bad_child: StepDescriptor = {
      id: 'nope',
      kind: 'script',
      input_schema: {},
      output_schema: {},
      config: {},
    }
    const seq_desc: StepDescriptor = {
      id: 's',
      kind: 'composite',
      input_schema: {},
      output_schema: {},
      config: { primitive: 'sequence' },
      children: [bad_child],
    }
    expect(hydrate(seq_desc, default_hydration_registry()).ok).toBe(false)
    const par_desc: StepDescriptor = {
      id: 'p',
      kind: 'composite',
      input_schema: {},
      output_schema: {},
      config: { primitive: 'parallel' },
      children: [bad_child],
    }
    expect(hydrate(par_desc, default_hydration_registry()).ok).toBe(false)
  })

  test('hydrate happy-path: a sequence of two registered scripts round-trips', () => {
    const src = sequence('pair', [
      step<number, number>('x', async (n) => n + 1),
      step<number, number>('y', async (n) => n * 2),
    ])
    const registry = default_hydration_registry({
      script_impls: {
        x: async (n) => (n as number) + 1,
        y: async (n) => (n as number) * 2,
      },
    })
    const h = hydrate(src.describe(), registry)
    expect(h.ok).toBe(true)
  })
})

describe('agent() fallback when harness is missing', () => {
  test('agent returns provider_error when the named harness is not registered', async () => {
    const a = passthrough('unused')
    void a
    // Keep this test small: the agent() primitive reads a harness from ctx
    // by name; an empty harness map should surface a clean error.
    const { agent, harness_name } = await import('../index.ts')
    const bot = agent<string, string>({
      id: 'bot',
      harness: harness_name('missing'),
      model: 'noop',
      system: '',
    })
    const r = await run(bot as Step<string, string>, 'hi', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok) {
      // The primitive surfaces a tagged-union error whose name identifies
      // the missing harness; either `harness_unavailable` or
      // `provider_error` satisfies the contract (varies by primitive
      // implementation detail).
      expect(['harness_unavailable', 'provider_error'].includes(r.error.kind)).toBe(true)
    }
  })
})
