# Provider

A `Provider` is foundry's wire-layer interface to an LLM. It takes an `InvokeRequest` and yields a stream of `ProviderEvent`s.

The engine **never** talks to a Provider directly. It talks to a `Harness`, and the harness is free to wrap a Provider — or a subprocess, or an HTTP transport, or nothing at all. Providers are a convenience for in-process, streaming LLM backends. They are not load-bearing on their own.

## Shape

```ts ignore
type Provider = {
  readonly name: ProviderName
  readonly capabilities: ReadonlySet<Capability>
  readonly invoke: (req: InvokeRequest) => AsyncIterable<ProviderEvent>
}
```

`name` is a branded string (see `provider_name`). `capabilities` declares what the provider supports (`streaming`, `tools`, `vision`, …). `invoke` is an async generator. The consumer is responsible for iterating it, flattening deltas into final output, surfacing tool calls, and signalling abort.

## InvokeRequest (6 fields, pinned)

```ts ignore
type InvokeRequest = {
  readonly model: string
  readonly system: string
  readonly input: unknown
  readonly tools?: readonly Tool[]
  readonly capabilities?: CapabilityRequest
  readonly budget?: BudgetLimit
}
```

The six-field cap is pinned by `packages/foundry-core/src/__tests__/contract.test.ts`. Adding a seventh field fails that test. If you need more, widen an existing field — typically `capabilities` or the tool definitions.

## ProviderEvent (8 variants, pinned)

```ts ignore
type ProviderEvent =
  | { type: 'message_start'; payload?: …  }
  | { type: 'content_block_delta'; text: string }
  | { type: 'message_delta'; payload?: … }
  | { type: 'message_stop'; reason?: string }
  | { type: 'tool_use'; tool_name, tool_input, tool_use_id }
  | { type: 'tool_result'; tool_use_id, result }
  | { type: 'usage'; tokens?, usd? }
  | { type: 'error'; message, cause? }
```

Eight variants, pinned by the contract test. Growth is inside a variant's payload, not by adding variants.

## Example — minimal executable Provider

```ts
import { provider_name, type Provider, type ProviderEvent } from 'foundry-core'

const fake: Provider = {
  name: provider_name('fake'),
  capabilities: new Set(['streaming']),
  invoke: async function* () {
    yield { type: 'message_start' } as ProviderEvent
    yield { type: 'content_block_delta', text: 'ok' } as ProviderEvent
    yield { type: 'message_stop', reason: 'end_turn' } as ProviderEvent
  },
}

const events: ProviderEvent[] = []
for await (const e of fake.invoke({ model: 'x', system: 's', input: 'i' })) {
  events.push(e)
}
if (events.length !== 3) throw new Error('provider did not yield three events')
```

Run this with the example-extraction runner (see `tools/check/README.md`) or paste it into any TypeScript file with `foundry-core` on the path.

## What Providers are not

- Not the place to do retry/backoff. That belongs in the harness.
- Not where tool-call dispatch happens. Tool results come back as `tool_result` events; the harness runs the tool and yields the result.
- Not a place to validate against an `output_schema`. The engine validates agent output; providers yield raw deltas.

## See also

- [`harness.md`](harness.md) — the step-execution interface, which usually wraps a Provider
- [`step.md`](step.md) — the Step interface and `run`
