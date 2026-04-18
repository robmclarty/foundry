# Serialization

Every `Step` answers `describe()` with a pure `StepDescriptor` — a JSON-ish tree with a stable key order. `hydrate(descriptor, registry)` rebuilds a runnable `Step` from that tree. The round-trip is deep-equal: `normalize_descriptor(hydrated.describe()) === normalize_descriptor(original.describe())`, and it holds for every primitive and every composite.

The serialization contract makes workflows portable. Describe a workflow once; replay it across processes; version it in git; diff it; apply shadow evaluation to a new candidate without rewriting the rest of the graph.

## StepDescriptor

```ts ignore
type StepDescriptor = {
  readonly id: string
  readonly kind: StepKind
  readonly config?: Readonly<Record<string, unknown>>
  readonly children?: readonly StepDescriptor[]
}
```

- `kind` narrows to `'script' | 'agent' | 'composite'`.
- `config` is a frozen, JSON-serialisable bag of primitive-specific fields — for `agent`, it's `{ harness, model, system }`; for `loop`, it includes `max_iterations` and the predicate-marker; for `ensemble`, it's `{ primitive: 'ensemble', mode, ... }`.
- `children` is the composite's substeps, in declaration order.

`normalize_descriptor` emits fields in the order fixed by `STABLE_DESCRIPTOR_KEYS`. This is what makes byte-for-byte round-trips possible.

## HydrationRegistry

Hydration needs two lookups:

- `factories` — keyed by a primitive marker on the descriptor's `config` (for `composite` kinds), mapping to a thunk that rebuilds the composite from its descriptor.
- `script_impls` — keyed by `step.id`, mapping to the JavaScript function body the script step carries. `describe` cannot serialize a function; the registry supplies it on hydrate.

```ts ignore
type HydrationRegistry = {
  readonly factories: Readonly<Record<string, (desc: StepDescriptor) => Result<Step<unknown, unknown>>>>
  readonly script_impls: Readonly<Record<string, (input: unknown, ctx: Context) => Promise<unknown>>>
}
```

`default_hydration_registry({ factories?, script_impls? })` builds the base registry with the eleven primitive factories wired up; you override or extend it per application.

## Example — round-trip a sequence

```ts
import {
  default_hydration_registry,
  hydrate,
  normalize_descriptor,
  sequence,
  step,
  type Step,
} from 'foundry-core'

const trim = step<string, string>('trim', async (s) => s.trim())
const upper = step<string, string>('upper', async (s) => s.toUpperCase())
const children: readonly Step<unknown, unknown>[] = [
  trim as Step<unknown, unknown>,
  upper as Step<unknown, unknown>,
]
const pipeline = sequence<string, string>('pipe', children)

const descriptor = pipeline.describe()
const registry = default_hydration_registry({
  script_impls: {
    trim: async (s) => String(s).trim(),
    upper: async (s) => String(s).toUpperCase(),
  },
})
const hydrated = hydrate(descriptor, registry)
if (!hydrated.ok) throw new Error('hydrate failed')

const before = normalize_descriptor(descriptor)
const after = normalize_descriptor(hydrated.value.describe())
if (JSON.stringify(before) !== JSON.stringify(after)) {
  throw new Error('round-trip not deep-equal')
}
```

## YAML

`yaml_to_descriptor(text)` and `descriptor_to_yaml(descriptor)` bridge the descriptor tree to a YAML file. The YAML representation is the human-editable form; descriptors are the canonical form.

## What does not round-trip

- **Function identity.** `describe` lists a script step's `id` only; `hydrate` uses the registry to look up the implementation. Two describes of the same step are deep-equal; the functions behind them are not.
- **Schemas beyond their name.** Custom Zod schemas are reduced to their `schema_name` in the descriptor. Rehydrating reinstalls the base schema from the registry.

## See also

- [`step.md`](step.md) — the `Step` shape and `run`
- [`shadow-eval.md`](shadow-eval.md) — serialized A/B evaluation depends on stable descriptors
