# foundry-core

The load-bearing types, engine, primitives, and serialization contract for Foundry workflows.

## Install

```sh
pnpm add foundry-core
```

## Quick start

```ts
import { step, sequence, run, make_context, ok } from 'foundry-core'

const greet = step('greet', async (name: string) => `hello, ${name}`)
const shout = step('shout', async (text: string) => ok(text.toUpperCase()))

const pipeline = sequence('pipeline', [greet, shout])

const ctx = make_context()
const result = await run(pipeline, 'world', ctx)
if (result.ok) {
  // result.value === 'HELLO, WORLD'
}
```

## Examples

1. `examples/single-agent` — a script → agent → script run against the mock harness. Start it with `pnpm --filter example-single-agent start`.
2. A ten-line workflow that fans out three jobs in parallel and joins — see the `parallel` JSDoc block in `src/primitives/parallel.ts`.
3. Round-trip a workflow through YAML and hydrate it back — see the `describe` and `hydrate` JSDoc blocks in `src/serialization/describe.ts`.

## API

The public API is exported from `src/index.ts`. Every symbol there carries a JSDoc block with parameters, return type, and at least one `@example`. The load-bearing contracts are:

- `Result<T>` and the combinators `ok`, `err`, `map_result`, `flat_map_result`
- `Step<I, O>`, `StepDescriptor`, `Agent`, `Tool`, `Context`, `Provider`, `Harness`
- The `StepError` tagged union
- The `Schema<T>` wrapper over Zod, and branded `HarnessName`, `ProviderName`, `StepId`
- The eleven primitives: `step`, `agent`, `sequence`, `parallel`, `branch`, `loop`, `map_step`, `with_feedback`, `checkpoint`, `passthrough`, `shadow_eval`
- The engine entrypoint `run(step, input, ctx)` and `make_context(overrides?)`
- `describe`, `hydrate`, and the `HydrationRegistry`

## Status

Pre-alpha. Contracts are locked for the alpha; changes ripple downstream.
