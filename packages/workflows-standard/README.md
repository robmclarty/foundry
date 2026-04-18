# workflows-standard

Composites that turn Foundry primitives into the patterns people actually need. Harness-agnostic; depends only on `foundry-core`.

## Install

```sh
pnpm add workflows-standard
```

## Quick start

```ts
import { with_feedback } from 'workflows-standard'
// re-exported from foundry-core for symmetry with the other composites
```

## Examples

1. `ensemble(specialists, synthesizer)` — lands in Phase 3.
2. `adversarial(worker, evaluator)` — lands in Phase 3.
3. `research_cycle(gap_analyzer, specialists, synthesizer, max_iterations)` — lands in Phase 3.

## API

Phase 1 ships only a re-export of `with_feedback` from `foundry-core`. The substantive composites arrive in Phase 3 of the alpha build.

## Status

Pre-alpha (shell).

## License

MIT. See [`LICENSE`](../../LICENSE) at the repo root.
