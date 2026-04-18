# Shadow evaluation

`shadow_eval(id, { main, judge })` runs two steps side by side. `main` is the critical path — its output flows downstream. `judge` runs in parallel and renders a verdict on the same input. If the judge returns `{ verdict: 'accept' }`, the main arm's output is used. If it returns `{ verdict: 'reject', reason }`, the composite fails with a typed error so the surrounding workflow can roll back.

Shadow eval is how Foundry supports A/B evaluation of a new candidate step without disturbing the graph around it: wrap the candidate as `main`, wrap a reference or evaluator as `judge`, keep going. In later builds (mindustry) the UI surfaces shadow-eval decisions on the factory graph.

## Pure-filesystem guardrail

`shadow_eval` is allowed to checkpoint and restore the working tree. It is **not** allowed to roll back external state (databases, APIs, third-party SaaS, email sends). Construction enforces this by walking each arm's descriptor:

- Composite steps must be one of the shipped primitives — `sequence`, `parallel`, `branch`, `loop`, `map`, `with_feedback`, `checkpoint`, `passthrough`, `shadow_eval`. Anything else throws.
- Script steps must either belong to a shipped primitive or declare `pure_filesystem: true` in their descriptor config.
- Agent steps are allowed — an agent cannot, by itself, mutate external state; any tool it invokes is the tool's responsibility.

The error message names the offender:

```text
shadow_eval: main contains a custom script "send-email" that did not declare
pure_filesystem: true; shadow_eval forbids steps that mutate state outside the repo
```

## Shape

```ts ignore
type ShadowEvalVerdict =
  | { verdict: 'accept' }
  | { verdict: 'reject'; reason: string }

type ShadowEvalOptions<I, O> = {
  readonly main: Step<I, O>
  readonly judge: Step<I, ShadowEvalVerdict>
  readonly checkpoint_id?: string
  readonly input_schema?: Schema<I>
  readonly output_schema?: Schema<O>
}
```

## Example — accept

```ts
import {
  make_context,
  ok,
  run,
  shadow_eval,
  step,
  type ShadowEvalVerdict,
} from 'foundry-core'

const candidate = step<string, string>('candidate', async (s) => `v2:${s}`)
const judge = step<string, ShadowEvalVerdict>(
  'judge',
  async () => ({ verdict: 'accept' })
)
const guarded = shadow_eval<string, string>('guarded', {
  main: candidate,
  judge,
})
const r = await run(guarded, 'x', make_context())
if (!r.ok || r.value !== 'v2:x') throw new Error('shadow_eval(accept) did not forward main output')
```

## Example — reject

```ts
import {
  make_context,
  run,
  shadow_eval,
  step,
  type ShadowEvalVerdict,
} from 'foundry-core'

const candidate = step<string, string>('candidate', async (s) => `v2:${s}`)
const veto = step<string, ShadowEvalVerdict>(
  'judge',
  async () => ({ verdict: 'reject', reason: 'latency regression' })
)
const guarded = shadow_eval<string, string>('guarded', {
  main: candidate,
  judge: veto,
})
const r = await run(guarded, 'x', make_context())
if (r.ok) throw new Error('shadow_eval(reject) should have produced an error')
```

## Events

`shadow_eval` emits `step_start` / `step_end` for itself and each arm. The verdict appears on a `step_progress` event so observers (CI, mindustry) can surface it without re-running the judge.

## See also

- [`step.md`](step.md) — the surrounding `Step` interface
- [`serialization.md`](serialization.md) — shadow evaluations round-trip like any other composite
