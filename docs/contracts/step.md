# Step

A `Step<I, O>` is foundry's atom of composition. Every primitive is one, every composite is one, and every workflow is one. `run(step, input, ctx)` executes it. `step.describe()` turns it into JSON; `hydrate(descriptor, registry)` turns JSON back into a runnable step.

The payoff is **compositional recursion**: any step position can hold any step. A sequence of steps is a step. An adversarial composite is a step. A whole workflow is a step.

## Shape

```ts ignore
type Step<I, O> = {
  readonly id: StepId
  readonly kind: StepKind
  readonly input_schema: Schema<I>
  readonly output_schema: Schema<O>
  readonly run: (input: I, ctx: Context) => Promise<Result<O>>
  readonly describe: () => StepDescriptor
}
```

- `id` is a branded `StepId` matching `/^[a-z][a-z0-9_-]*$/i`. Dots are forbidden; dots would collide with descriptor paths.
- `kind` is `'script' | 'agent' | 'composite'`.
- `input_schema` / `output_schema` are `Schema<T>` wrappers; the engine calls `validate_input` / `validate_output` around every step.
- `run` returns a tagged `Result`. It must not throw. Failures become `err(StepError)`.
- `describe` returns a pure `StepDescriptor` — see [`serialization.md`](serialization.md).

## The eleven primitives

`foundry-core` exports eleven primitives, each returning a `Step`:

- `step(id, fn)` — a deterministic script step.
- `agent({ id, harness, model, system, … })` — an LLM call.
- `passthrough(id)` — identity; useful for naming a stage.
- `sequence(id, children)` — run children in order, threading output to input.
- `parallel(id, children)` — run children in parallel with the same input; collect by id.
- `branch(id, { arms })` — first-match routing on input.
- `loop(id, { body, while, max_iterations })` — repeat body until predicate or cap.
- `map(id, { child })` — apply a child step to each element of an input array.
- `with_feedback(id, { body, judge, max_retries })` — worker + judge with retry-on-fail.
- `checkpoint(id, { body })` — mark a step as a resume point for shadow eval.
- `shadow_eval(id, { candidate, reference, compare })` — run two steps, return the reference's output, carry the comparison verdict on events.

## Example — run a script step

```ts
import { make_context, ok, run, step, type Result } from 'foundry-core'

const upper = step<string, string>('upper', async (s) => s.toUpperCase())
const result: Result<string> = await run(upper, 'hello', make_context())
if (!result.ok || result.value !== 'HELLO') {
  throw new Error('script step did not uppercase')
}
```

## Example — compose two steps

```ts
import { make_context, run, sequence, step, type Step } from 'foundry-core'

const trim = step<string, string>('trim', async (s) => s.trim())
const upper = step<string, string>('upper', async (s) => s.toUpperCase())
const children: readonly Step<unknown, unknown>[] = [
  trim as Step<unknown, unknown>,
  upper as Step<unknown, unknown>,
]
const pipeline = sequence<string, string>('pipe', children)
const r = await run(pipeline, '  hi  ', make_context())
if (!r.ok || r.value !== 'HI') {
  throw new Error('sequence did not trim-then-uppercase')
}
```

## Failure discipline

Steps must not throw. Return `err(step_error)` instead. The engine's contract is that a step's promise never rejects — the `Result` tag carries success or failure. A thrown exception inside `run` is converted by the engine into an `internal_error`, but that path is for bugs, not control flow.

## See also

- [`serialization.md`](serialization.md) — `describe` and `hydrate`
- [`harness.md`](harness.md) — where agent steps delegate
- [`shadow-eval.md`](shadow-eval.md) — the A/B-candidate primitive in detail
