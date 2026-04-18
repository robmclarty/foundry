# harness-mock

A deterministic in-process Harness for Foundry. Canned responses, configurable latency, declared capabilities, zero network traffic.

## Install

```sh
pnpm add harness-mock
```

## Quick start

```ts
import { agent, make_context, run, harness_name } from 'foundry-core'
import { make_mock_harness } from 'harness-mock'

const mock = make_mock_harness({
  name: 'mock',
  responses: [{ match: /.*/, output: 'stub' }],
})

const chat = agent({
  id: 'chat',
  harness: harness_name('mock'),
  model: 'mock-small',
  system: 'echo the user message',
})

const ctx = make_context({ harnesses: [mock] })
const result = await run(chat, 'hello', ctx)
```

## Examples

1. A canned response keyed by exact match — see `make_mock_harness` JSDoc.
2. Regex matching with capture groups — see `make_mock_harness` JSDoc.
3. Capability-mismatch errors — request `skills` against a harness that does not declare that capability; the agent step resolves to a typed `HarnessUnavailable`.

## API

All exports live in `src/index.ts`:

- `make_mock_harness(config)` — build a `Harness` from a list of canned responses
- `MockResponse` — the union type for canned responses (exact / regex / callback)
- `DEFAULT_MOCK_CAPABILITIES` — the capabilities the mock declares by default
- `NetworkForbiddenError` — test helper thrown by the network-silence guard

## Status

Pre-alpha. Shipped alongside the real harness as a first-class citizen.

## License

MIT. See [`LICENSE`](../../LICENSE) at the repo root.
