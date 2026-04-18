# Foundry — Usage Examples

*Idiomatic syntax for writing workflows, blocks, and steps with foundry.
All snake_case, all plain data, no classes. The pattern that keeps recurring:
a step is a value, composition is function application.*

## 1. A leaf script step

The smallest unit. A function wrapped with `step()` so it participates in the
engine.

```ts
import { step, ok, err } from 'foundry-core'
import { z } from 'zod'

const count_words = step({
  id: 'count_words',
  input_schema: z.object({ text: z.string() }),
  output_schema: z.object({ count: z.number() }),
  run: async ({ text }, ctx) => {
    const count = text.trim().split(/\s+/).length
    ctx.logger.debug('counted', { count })
    return ok({ count })
  },
})
```

Everything the engine needs is on the value: `id`, schemas, and `run`. Errors
return `err(...)` instead of throwing.

## 2. An agent step

Dispatches to a harness resolved from the context.

```ts
import { agent } from 'foundry-core'
import { z } from 'zod'

const summarize = agent({
  id: 'summarize',
  harness: 'claude-code',
  model: 'claude-haiku-4-5-20251001',
  system: 'You summarize. One paragraph. No preamble.',
  input_schema: z.object({ article: z.string() }),
  output_schema: z.object({ summary: z.string() }),
})
```

`system` can also be a function of the input:
`system: (input) => \`summarize this ${input.genre} article\``.

## 3. A tool the agent can call

Tools are plain data — a name, a schema, a function.

```ts
import { tool } from 'foundry-core'
import { z } from 'zod'
import { readFile } from 'node:fs/promises'

const read_repo_file = tool({
  name: 'read_repo_file',
  description: 'Read a file from the current repo, relative to cwd.',
  input_schema: z.object({ path: z.string() }),
  run: async ({ path }, ctx) => {
    const contents = await readFile(`${ctx.cwd}/${path}`, 'utf8')
    return ok({ contents })
  },
})

const code_reviewer = agent({
  id: 'code_reviewer',
  harness: 'claude-code',
  model: 'claude-sonnet-4-6',
  system: 'Review the diff. Cite file paths. Flag real bugs only.',
  tools: [read_repo_file],
  input_schema: z.object({ diff: z.string() }),
  output_schema: z.object({ findings: z.array(z.string()) }),
})
```

When `claude --print` emits a `tool_use` for `read_repo_file`, the harness
validates the input, calls `run`, and posts the result back.

## 4. Requesting Claude Code capabilities

Skills, subagents, MCP servers — declared per-agent.

```ts
const game_dev_builder = agent({
  id: 'game_dev_builder',
  harness: 'claude-code',
  model: 'claude-opus-4-7',
  system: 'Implement the phase spec. Commit when done.',
  capabilities: {
    skills: ['game-dev'],
    subagents: ['pixel-art-reviewer'],
    mcp: ['foundry-verify'],
  },
  input_schema: phase_spec_schema,
  output_schema: build_output_schema,
})
```

The harness translates each into `claude --print --skill game-dev --subagent …`
flags at spawn time.

## 5. Composing primitives

`sequence`, `parallel`, `map`, `branch` — each is a factory returning a plain
`Step`.

```ts
import { sequence, parallel, map } from 'foundry-core'

const ingest = sequence({
  id: 'ingest',
  steps: [fetch_article, count_words, summarize],
})

const ingest_many = map({
  id: 'ingest_many',
  over: (input: { urls: string[] }) => input.urls.map((url) => ({ url })),
  body: ingest,
})

const triage = parallel({
  id: 'triage',
  steps: {
    summary: summarize,
    keywords: extract_keywords,
    sentiment: classify_sentiment,
  },
})
// output is { summary: ..., keywords: ..., sentiment: ... }
```

## 6. Using a composite from the standard library

`adversarial` pairs a worker with an evaluator that can veto and ask for a
retry.

```ts
import { adversarial } from '@foundry/workflows-standard'

const essay_worker = agent({
  id: 'essay_worker',
  harness: 'claude-code',
  model: 'claude-opus-4-7',
  system: 'Write an essay on the assigned topic. 800 words.',
  input_schema: z.object({ topic: z.string(), feedback: z.string().optional() }),
  output_schema: z.object({ essay: z.string() }),
})

const essay_evaluator = agent({
  id: 'essay_evaluator',
  harness: 'claude-code',
  model: 'claude-sonnet-4-6',
  system: 'Return { verdict: "pass" } or { verdict: "fail", feedback }.',
  input_schema: z.object({ essay: z.string() }),
  output_schema: z.discriminatedUnion('verdict', [
    z.object({ verdict: z.literal('pass') }),
    z.object({ verdict: z.literal('fail'), feedback: z.string() }),
  ]),
})

const write_essay = adversarial({
  id: 'write_essay',
  worker: essay_worker,
  evaluator: essay_evaluator,
  max_retries: 3,
})
```

On a `fail` verdict, the feedback is appended to the worker's input and the
worker runs again. Up to three times.

## 7. Ensemble

Fan out, synthesize.

```ts
import { ensemble } from '@foundry/workflows-standard'

const specialist = (name: string, overlay: string) =>
  agent({
    id: `spec_${name}`,
    harness: 'claude-code',
    model: 'claude-sonnet-4-6',
    system: `You are the ${name} specialist. ${overlay}`,
    input_schema: shape_schema,
    output_schema: proposal_schema,
  })

const synthesizer = agent({
  id: 'synthesizer',
  harness: 'claude-code',
  model: 'claude-opus-4-7',
  system: 'Merge the proposals. Resolve disagreements. Prefer concrete over abstract.',
  input_schema: z.object({ proposals: z.array(proposal_schema) }),
  output_schema: final_spec_schema,
})

const specify = ensemble({
  id: 'specify',
  specialists: [
    specialist('completeness', 'Find gaps. Add edge cases.'),
    specialist('clarity', 'Convert vague language to verifiable criteria.'),
    specialist('pragmatism', 'Flag overreach. Suggest proven defaults.'),
  ],
  synthesizer,
})
```

## 8. A user-defined block

A "block" is just a function that returns a step. You write it exactly the way
foundry's own composites are written — no second-class citizenship.

```ts
// your project's lib/research_then_write.ts

import { sequence, agent, type Step } from 'foundry-core'
import { z } from 'zod'

const research_then_write_input = z.object({
  topic: z.string(),
  audience: z.string(),
})
const research_then_write_output = z.object({
  article: z.string(),
  sources: z.array(z.string()),
})

type ResearchThenWriteInput = z.infer<typeof research_then_write_input>
type ResearchThenWriteOutput = z.infer<typeof research_then_write_output>

export const research_then_write = (
  id: string,
  model: string,
): Step<ResearchThenWriteInput, ResearchThenWriteOutput> => {
  const researcher = agent({
    id: `${id}_researcher`,
    harness: 'claude-code',
    model,
    system: 'Gather 5 sources. Return {sources, notes}.',
    capabilities: { mcp: ['web-search'] },
    input_schema: research_then_write_input,
    output_schema: z.object({
      sources: z.array(z.string()),
      notes: z.string(),
    }),
  })

  const writer = agent({
    id: `${id}_writer`,
    harness: 'claude-code',
    model,
    system: 'Write a 1000-word article for the given audience, citing sources.',
    input_schema: z.object({
      topic: z.string(),
      audience: z.string(),
      sources: z.array(z.string()),
      notes: z.string(),
    }),
    output_schema: research_then_write_output,
  })

  return sequence({
    id,
    steps: [researcher, writer],
  })
}
```

Used like any primitive:

```ts
const write_about_otters = research_then_write('otters_article', 'claude-opus-4-7')
```

This is the **vocabulary construction** that the vision doc calls out. Your
block composes with foundry's primitives because it *is* a foundry step.

## 9. A full workflow

Putting it together — a mini-ridgeline that shapes, specifies, and builds.

```ts
import { sequence, checkpoint, shadow_eval } from 'foundry-core'

const my_pipeline = sequence({
  id: 'my_pipeline',
  steps: [
    checkpoint({ id: 'before_shape' }),
    shape,                              // an agent
    specify,                            // the ensemble from §7
    checkpoint({ id: 'before_build' }),
    shadow_eval({
      id: 'build_with_shadow',
      main: build_phase,                // writes to .foundry/run/<id>/
      judge: adversarial_evaluator,     // reads the same location
    }),
    commit_phase,
  ],
})
```

`shadow_eval` runs the judge in parallel against shared filesystem state. The
workflow joins on the verdict before `commit_phase`; on veto, git rolls back
to `before_build`.

## 10. Running a workflow

```ts
import { create_context, run } from 'foundry-core'
import { claude_code_harness } from '@foundry/harness-claude-code'

const ctx = create_context({
  cwd: process.cwd(),
  harnesses: [claude_code_harness()],
  budget: { usd_limit: 5.00 },
})

const result = await run(my_pipeline, { topic: 'otters' }, ctx)

if (!result.ok) {
  console.error(`${result.error.kind}: ${result.error.message}`)
  process.exit(1)
}

console.log(result.value)
```

## 11. Subscribing to events

The engine emits structured events at every step boundary — useful for
logging, telemetry, or later for mindustry.

```ts
const ctx = create_context({
  cwd: process.cwd(),
  harnesses: [claude_code_harness()],
  on_event: (event) => {
    if (event.type === 'step_start') {
      console.log(`▶ ${event.step_id}`)
    }
    if (event.type === 'step_end') {
      console.log(`✓ ${event.step_id} (${event.duration_ms}ms)`)
    }
    if (event.type === 'step_error') {
      console.log(`✗ ${event.step_id}: ${event.error.kind}`)
    }
  },
})
```

## 12. Round-trip serialization

Every step can describe itself; any descriptor can be hydrated back into a
step. This is what lets mindustry edit workflows visually later.

```ts
import { hydrate, default_registry } from 'foundry-core'
import { stringify, parse } from 'yaml'

const yaml = stringify(my_pipeline.describe())
// → stable YAML, checked into git, editable by hand

const descriptor = parse(yaml)
const restored = hydrate(descriptor, default_registry)

// Invariant: restored.describe() deep-equals my_pipeline.describe()
await run(restored, { topic: 'otters' }, ctx)
```

---

The pattern that keeps recurring: **a step is a value, composition is function
application**. No fluent builders, no inheritance, no `this`. If you find
yourself wanting a `.chain().then()` API, you want a composite instead — and
writing one is the same shape as writing a function.
