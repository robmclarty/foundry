# Harness

A `Harness` is foundry's step-execution boundary. The engine calls `harness.execute(config, ctx)`; everything else — subprocess management, HTTP transport, credential handling, token accounting, retry, capability resolution — sits behind that one method.

The engine never imports a harness package. `foundry-core` knows how to call a `Harness`, but it does not know how to be one. The mock harness ships alongside the real one as a first-class citizen.

## Shape

```ts ignore
type Harness = {
  readonly name: HarnessName
  readonly capabilities: ReadonlySet<Capability>
  readonly execute: (config: AgentExecutionConfig, ctx: Context) => Promise<Result<AgentOutput>>
}
```

`name` brands the harness (e.g. `harness_name('claude-code')`). `capabilities` is the set of features the harness advertises. `execute` is the load-bearing method: it resolves the config, does whatever I/O is required, and returns a `Result<AgentOutput>` — either `ok({ output, usage? })` or `err(StepError)`.

## The execution config

`AgentExecutionConfig` is what the harness sees. `system` has been materialized to a string (templates resolved), `input` is concrete, tools and capabilities are pre-resolved.

```ts ignore
type AgentExecutionConfig = {
  readonly agent_id: string
  readonly model: string
  readonly system: string
  readonly input: unknown
  readonly tools?: readonly Tool[]
  readonly capabilities?: CapabilityRequest
  readonly budget?: BudgetLimit
}
```

## Event emission

Harnesses **must** forward provider-level signal through `ctx.emit` as `provider` events. The engine translates `step_start` / `step_end` around every `execute` call itself; the harness is responsible only for what happens inside.

```ts ignore
ctx.emit({ type: 'provider', step_id: exec.agent_id, ts: Date.now(), event })
```

## Failure discipline

The engine never throws across the harness boundary. Failures must be returned as `err(StepError)`:

- `provider_error` — the underlying provider or subprocess failed
- `harness_unavailable` — the harness was requested but not registered on `ctx`
- `budget_exhausted` — the request would exceed the per-step budget
- `user_aborted` — the caller aborted via `ctx.abort`

See `packages/foundry-core/src/errors.ts` for the full tagged union.

## Example — minimum usable harness

```ts
import {
  err,
  harness_name,
  make_context,
  ok,
  provider_error,
  type AgentExecutionConfig,
  type AgentOutput,
  type Context,
  type Harness,
  type Result,
} from 'foundry-core'

const echo: Harness = {
  name: harness_name('echo'),
  capabilities: new Set(['streaming']),
  execute: async (
    exec: AgentExecutionConfig,
    _ctx: Context
  ): Promise<Result<AgentOutput>> => {
    if (typeof exec.input !== 'string') {
      return err(
        provider_error({
          step_id: exec.agent_id,
          phase: 'run',
          provider: harness_name('echo'),
          cause: 'bad_input',
          message: 'echo harness only accepts string input',
        })
      )
    }
    return ok({ output: `echo(${exec.input})` })
  },
}

const r = await echo.execute(
  { agent_id: 'echo1', model: 'n/a', system: '', input: 'hi' },
  make_context()
)
if (!r.ok || (r.value.output as string) !== 'echo(hi)') {
  throw new Error('harness did not round-trip input')
}
```

## The reference harnesses

- `@foundry/harness-mock` — canned-response, network-silent, first-class citizen. Used for foundry's own tests, and for workflow authors' unit tests.
- `@foundry/harness-claude-code` — wraps the `claude --print` subprocess. OAuth authenticated on the host via the Claude Code CLI; the harness never sees credentials.

## See also

- [`provider.md`](provider.md) — the wire-layer interface a harness often wraps
- [`step.md`](step.md) — where the harness boundary sits relative to `run`
