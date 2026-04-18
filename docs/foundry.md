# Foundry — Architecture

*How the system works, how it is used, and how users extend it into ever
greater compounding complexity. Companion to `vision.md` (why),
`spec/spec.md` (what), `spec/constraints.md` (hard limits), `taste.md`
(preferences), and `usage.example.md` (syntax).*

---

## 1. The organizing principle

Everything in foundry falls out of one move:

> **A workflow is a step, and any step position can hold a workflow.**

That is not a feature. It is the shape of the whole system. A workflow that
coordinates other workflows is the same *kind* of thing as the workflows it
coordinates, just one level up. A factory of factories is still a factory.
Nested claws are still claws. The substance is stable at every scale.

```
            ┌─────────────────────────────────────┐
            │               WORKFLOW              │
            │   ┌─────────┐  ┌─────────────────┐  │
            │   │  STEP   │  │    WORKFLOW     │  │
            │   │ (leaf)  │  │  ┌───────────┐  │  │
            │   └─────────┘  │  │   STEP    │  │  │
            │                │  └───────────┘  │  │
            │   ┌─────────┐  │  ┌───────────┐  │  │
            │   │  STEP   │  │  │ WORKFLOW  │  │  │
            │   │ (leaf)  │  │  │           │  │  │
            │   └─────────┘  │  │   …       │  │  │
            │                │  └───────────┘  │  │
            │                └─────────────────┘  │
            └─────────────────────────────────────┘
                  same shape at every level
```

The rest of this document is the machinery that preserves this property.

---

## 2. The four layers

Foundry is layered; each layer depends only on the one below.

```
 ┌─────────────────────────────────────────────────────┐
 │  mindustry       (authoring + monitoring UI)        │  ← later build
 ├─────────────────────────────────────────────────────┤
 │  workflow library                                   │
 │  (ensemble, adversarial, research_cycle,            │
 │   refine_loop, plus user-authored blocks)           │
 ├─────────────────────────────────────────────────────┤
 │  foundry core                                       │
 │  (types, primitives, engine, serialization,         │
 │   agent primitive, tool shape, context, events)     │
 ├─────────────────────────────────────────────────────┤
 │  harnesses                                          │
 │  (harness-claude-code, harness-mock,                │
 │   later: harness-claude-api, harness-ollama)        │
 └─────────────────────────────────────────────────────┘
                      ↑
              providers / external systems
            (claude --print subprocess, mock
             canned streams, future HTTP, etc.)
```

- **Core** depends on nothing inside foundry. It defines types, the engine,
  primitives, and serialization.
- **Harnesses** depend on core only. They do *not* know about each other;
  coordination across harnesses happens at the framework layer via composition.
- **Workflow library** depends on core only. Composites are harness-agnostic;
  they operate on `Step<I, O>` values regardless of which harness an inner
  agent dispatches to.
- **Mindustry** depends on core's descriptor format, not on the engine. It can
  render, edit, and save workflows without running any of them.

This one-way dependency is a hard rule (enforced by a CI check). It is what
lets the pieces compose without anyone importing anyone they should not.

---

## 3. A step is a value

The universal primitive:

```ts
type Step<I, O> = {
  id: string
  kind: 'agent' | 'script' | 'composite'
  input_schema: Schema<I>
  output_schema: Schema<O>
  describe: () => StepDescriptor
  run: (input: I, ctx: Context) => Promise<Result<O>>
}
```

A step is plain data. The fields are the contract. There is no class, no
`this`, no inheritance. An `Agent` is a `Step` with `kind: 'agent'` plus a few
extra fields. A `sequence` is a `Step` with `kind: 'composite'` and children.
A leaf script is a `Step` with `kind: 'script'` and a user-supplied `run`.

Because a step is a value, you can:

- **Pass it around.** `const workflow = sequence([a, b, c])`.
- **Put it in a list.** `parallel({ a, b, c })`.
- **Describe it.** `workflow.describe()` returns JSON-serializable data.
- **Hydrate it back.** `hydrate(descriptor, registry)` reconstructs the step.
- **Run it.** `run(step, input, ctx)` executes it.

The consequence: **the thing you author, the thing you serialize, the thing
you render in the UI, and the thing the engine runs are the same thing,
viewed four ways.**

---

## 4. The engine is one function

```
run(step, input, ctx) → Promise<Result<O>>
```

One entry point. It dispatches on `step.kind`:

```mermaid
flowchart TD
    A[run step, input, ctx] --> B{step.kind?}
    B -->|'script'| C[step.run input ctx]
    B -->|'agent'| D[resolve harness<br/>from ctx.harnesses]
    B -->|'composite'| E[interpret substructure]

    D --> F[harness.execute<br/>config, ctx]
    F --> G[drive provider loop]
    G --> H[stream events<br/>via ctx.emit]

    E --> I{composite type?}
    I -->|sequence| J[thread outputs<br/>short-circuit on fail]
    I -->|parallel| K[Promise.allSettled<br/>collect by key]
    I -->|branch| L[first matching arm<br/>or fallback]
    I -->|loop| M[body until cond or max]
    I -->|map| N[body per element]
    I -->|with_feedback| O[worker + evaluator<br/>retry on fail]
    I -->|shadow_eval| P[main critical path<br/>judge in parallel]

    C --> Z[Result<O>]
    H --> Z
    J --> Z
    K --> Z
    L --> Z
    M --> Z
    N --> Z
    O --> Z
    P --> Z
```

Properties of this design:

- **Stateless across runs.** All run-specific state lives in the `Context`
  argument. The engine itself is pure interpretation.
- **Trivially testable.** Pass a mock context; assert on emitted events.
- **Snapshot-and-resume possible.** Persist the context between steps; no
  hidden engine state gets left behind.
- **Minimal surface.** One function. No pluggable runners, no strategy
  pattern, no "alternative backends."

---

## 5. Context flows explicitly

`Context` is the only channel for side effects. Nothing in foundry reads from
module-level state, singletons, or process-wide registries.

```
Context {
  logger       — structured logging
  budget       — dollar / token limits
  harnesses    — HarnessName → Harness (resolved at run time)
  providers    — ProviderName → Provider
  cwd          — working directory for file I/O
  git          — GitInterface (checkpoint, rollback)
  abort        — AbortSignal (Ctrl-C, timeout, parent cancel)
  emit         — (event) => void
  extensions   — workflow-scoped custom state
}
```

When a composite runs its children, the engine passes a **scoped child
context**, not the parent's context verbatim:

```mermaid
flowchart LR
    P[Parent Context<br/>budget=$5<br/>abort=S1<br/>logger=root] --> E[engine.run<br/>composite]
    E --> C1[Child Context A<br/>budget=$5 shared<br/>abort=S1.link<br/>logger=root:step_a]
    E --> C2[Child Context B<br/>budget=$5 shared<br/>abort=S1.link<br/>logger=root:step_b]
    C1 --> G1[grandchild<br/>further scoped]
    C2 --> G2[grandchild<br/>further scoped]
```

Scoping rules:

- **Budget is shared by reference.** Children draw from the same pool;
  exhaustion in one child surfaces in siblings.
- **Abort is linked.** The child's `AbortSignal` fires when the parent
  aborts. A child can abort itself without aborting the parent.
- **Logger is prefixed.** Every child's log line carries its ancestry in
  the `step_id` chain.
- **Extensions are copy-on-write.** A child can write to `ctx.extensions`
  without mutating the parent's. This keeps nested workflows
  independently sandboxed.

This is the invariant that makes recursion actually recursive. A flat
global context would let nested workflows quietly step on each other.

---

## 6. Events: the shared backbone

The engine emits structured events at every step boundary. Anyone can
subscribe.

```mermaid
flowchart LR
    subgraph Engine
        S1[step_start] --> S2[step_progress*] --> S3[step_end / step_error]
    end

    Engine -->|ctx.emit| Bus((event bus))

    Bus --> L[default console logger]
    Bus --> M[mindustry UI<br/>later build]
    Bus --> T[telemetry sink<br/>user-supplied]
    Bus --> R[runs.jsonl<br/>.foundry/run/ID/events.jsonl]
    Bus --> J[shadow judge<br/>reads event stream]
```

Event types (capped at ≤8 variants by contract):

| type          | when                              | payload                 |
|---------------|-----------------------------------|-------------------------|
| `step_start`  | entering any step                 | `{ step_id, ts }`       |
| `step_end`    | step returned `ok`                | `{ step_id, ts, value }`|
| `step_error`  | step returned `err`               | `{ step_id, ts, error }`|
| `step_progress` | long-running step updating       | `{ step_id, payload }`  |
| `tool_call`   | agent invoked a tool              | `{ step_id, tool, input }` |
| `tool_result` | tool returned                     | `{ step_id, tool, result }` |
| `token_usage` | harness reported tokens           | `{ step_id, input_tok, output_tok, cost_usd }` |
| `workflow_end`| outermost step terminated         | `{ ok, duration_ms }`   |

**Events are structured data, not text.** They are the narrative of what
happened, in a form you can diff, query, and replay.

---

## 7. Harnesses mediate the provider boundary

A harness translates foundry's `agent()` step into a concrete run of a
provider. Its job is to absorb the mess of wire protocols, subprocess
lifecycles, and streaming formats so that a workflow author sees a uniform
contract.

### 7.1 The claude-code harness in detail

```mermaid
sequenceDiagram
    participant W as Workflow
    participant E as Engine
    participant H as harness-claude-code
    participant CP as claude --print subprocess
    participant T as Tool runtime

    W->>E: run(agent_step, input, ctx)
    E->>H: harness.execute(config)
    H->>CP: spawn claude --print<br/>--output-format stream-json<br/>--model claude-opus-4-7<br/>--skill game-dev
    H-->>CP: stdin: user prompt (input + system)

    loop stream JSON events
        CP-->>H: {type: content_block_delta, delta}
        H->>E: ctx.emit(content_delta)
        CP-->>H: {type: tool_use, name, input}
        H->>E: ctx.emit(tool_call)
        H->>T: tool.run(input, ctx)
        T-->>H: Result<output>
        H->>E: ctx.emit(tool_result)
        H-->>CP: tool_result message
    end

    CP-->>H: {type: message_stop}
    CP-->>H: exit 0
    H->>E: Result<agent_output>
    E->>W: Result propagates
```

**What the harness owns (not the workflow author):**

- Subprocess lifecycle: startup timeout, stall timeout, SIGTERM → SIGKILL.
- Stream parsing: partial chunks across fd boundaries, malformed JSON
  recovery.
- Tool dispatch: schema validation, `ctx` injection, `tool_result`
  posting back to the subprocess.
- Retry on malformed args: bounded retries before surfacing
  `ProviderError`.
- Token accounting: parse usage events, subtract from `ctx.budget`.
- OAuth state: assume the `claude` CLI is logged in; surface
  `HarnessUnavailable` otherwise.

**What the workflow author writes:** the `agent({...})` call. Nothing else.

### 7.2 Harness substitution

Swapping harnesses is a one-line change on the agent config:

```ts
agent({ ..., harness: 'claude-code' })   // subprocess, OAuth, rich tools
agent({ ..., harness: 'mock' })          // canned responses, offline tests
agent({ ..., harness: 'claude-api' })    // direct HTTP, cheap eval (future)
agent({ ..., harness: 'ollama-local' })  // local model (future)
```

The `Provider` contract is kept small and stable (≤6 invoke-request fields,
≤8 event variants) precisely so that new harnesses can be added without
touching core.

---

## 8. Tools are data

A tool is `{ name, description, input_schema, run }`. Plain data. The agent
declares which tools it has; the harness converts them to the provider's
wire format at invocation time.

```mermaid
flowchart LR
    A[Agent config<br/>tools: tool[] ] --> H[Harness]
    H --> W[Provider wire format<br/>e.g. claude tool schema]
    W --> P((Provider))
    P -->|model emits tool_use| H
    H -->|match by name<br/>validate input| TR[Tool.run]
    TR --> R[Result]
    R -->|tool_result| H
    H --> P
```

**MCP integration** is just another tool adapter:

```ts
const search_tool = mcp_tool('http://localhost:3000/mcp', 'web-search')
// → returns a Tool with schema resolved from the MCP server
```

**Claude Code named tools** (`bash`, `text_editor`, `computer_use`) are
handled by the harness itself via capabilities, not by the Tool registry —
because they are not foundry-owned, they are provider-owned:

```ts
agent({
  ...,
  capabilities: {
    named_tools: ['bash', 'text_editor'],
    skills: ['game-dev'],
    subagents: ['reviewer'],
    mcp: ['foundry-verify'],
  },
})
```

The harness forwards these as CLI flags to `claude --print`. Other harnesses
that do not expose them will reject the capability request with a typed
`HarnessUnavailable` at construction time — failing loudly, not silently
degrading.

---

## 9. Composites interpret substructures

Every composite is a `Step` with `kind: 'composite'` and `children`. The
engine reads the substructure and interprets it. Here are the basic shapes.

### Sequence — thread outputs, short-circuit on failure

```
sequence                         in ──▶ A ──▶ B ──▶ C ──▶ out
 ├─ A                                        ×          (C skipped)
 ├─ B  (fails)
 └─ C
```

### Parallel — fan out by key, `Promise.allSettled`

```
                ┌── A ──┐
           in ──┼── B ──┼──▶ { a: R, b: R, c: R }
                └── C ──┘
```

### Branch — first matching arm, optional fallback

```
         ┌─ predicate_1 ─▶ arm_1 ──▶ out
in ──────┼─ predicate_2 ─▶ arm_2 ──▶ out
         └─ fallback    ─▶ arm_f ──▶ out
```

### Loop — body until condition flips

```
in ──▶ body ──▶ cond? ──no──▶ body ──▶ cond? ──yes──▶ out
         ▲                      │
         └──────────────────────┘
     (max_iterations bound guards runaway loops)
```

### Map — body per element, preserve index

```
                     ┌── body(x1) ── y1 ──┐
in = [x1, x2, x3] ───┼── body(x2) ── y2 ──┼──▶ [y1, y2, y3]
                     └── body(x3) ── y3 ──┘
```

### with_feedback — worker + evaluator, retry on fail

```mermaid
flowchart LR
    I[input] --> W[worker]
    W --> E[evaluator]
    E -->|pass| O[output]
    E -->|fail feedback| W2[worker<br/>input + feedback]
    W2 --> E2[evaluator]
    E2 -->|pass| O
    E2 -->|fail| F[fail after<br/>max_retries]
```

### shadow_eval — critical path + parallel judge

```mermaid
flowchart LR
    I[input] --> M[main phase<br/>builder agent]
    M -->|writes artifacts| FS[(.foundry/run/ID/<br/>diff.patch<br/>events.jsonl)]
    I --> J[shadow judge<br/>starts in parallel]
    FS --> J
    J --> V{verdict?}
    M --> G{join point}
    V --> G
    G -->|approve| N[next phase]
    G -->|veto| R[git checkpoint<br/>rollback]
```

`shadow_eval` is the pattern that turns the evaluator from a sequential
gate into a parallel sensor, reclaiming wall-clock time. The contract: the
main phase must communicate via the filesystem (it does, by writing to
`.foundry/run/<id>/`), and rollback is pure-filesystem via git. Workflows
that mutate state outside the repo cannot use this primitive.

---

## 10. Serialization: the round-trip invariant

Every step can describe itself. Every descriptor can be hydrated back.

```mermaid
flowchart LR
    TS[TypeScript workflow<br/>sequence A B C ] -->|describe| D1[StepDescriptor<br/>JSON/YAML]
    D1 -->|hydrate registry| TS2[restored workflow]
    TS2 -->|describe| D2[StepDescriptor<br/>JSON/YAML]
    D1 -.->|deep-equal| D2
```

**The invariant:**
`hydrate(workflow.describe(), registry).describe()` deep-equals
`workflow.describe()`.

Tested for every primitive and every composite. If it fails for any, the
recursive promise collapses — you cannot safely move a workflow between
code, YAML, and the UI. This is acid-test level.

Data form:

```yaml
id: my_pipeline
kind: composite
input_schema: { type: object, properties: { topic: { type: string } } }
output_schema: { type: object, properties: { result: { type: string } } }
config:
  composite_type: sequence
children:
  - id: before_shape
    kind: composite
    config: { composite_type: checkpoint, checkpoint_id: before_shape }
  - id: shape
    kind: agent
    config:
      harness: claude-code
      model: claude-opus-4-7
      system: "You shape projects. Ask clarifying questions."
      capabilities: { skills: [shaper] }
  - id: specify
    kind: composite
    config: { composite_type: ensemble }
    children: [ ... ]
```

This is the canonical form. Mindustry reads and writes it. A registry resolves
kind-specific `config` back into executable steps at hydration time.

---

## 11. The filesystem as shared state

Shadow evaluation, memory, and reproducible runs all depend on a specific
filesystem layout under `.foundry/`.

```
.foundry/
├── config.yaml                  # harness registry, default models, budgets
├── memory.sqlite                # Tier 2 memory (lessons, decisions, traces)
├── rules/                       # Tier 1 memory, git-tracked
│   ├── ast-grep/                # structural rules
│   ├── taste.md                 # inferential guides
│   └── constraints.md
├── workflows/                   # saved workflow descriptors (YAML)
│   ├── my_pipeline.yaml
│   └── quick_fix.yaml
└── run/                         # per-run artifacts, GC'd periodically
    └── <run_id>/
        ├── events.jsonl         # append-only event log
        ├── diff.patch           # current diff at last checkpoint
        ├── verdict.json         # shadow judge's latest verdict
        └── phases/
            └── <phase_id>/
                ├── input.json
                ├── output.json
                └── logs.txt
```

Why this matters:

- **Inspectable without foundry running.** `cat .foundry/run/*/verdict.json`
  tells you what happened. `git log .foundry/rules/` tells you how the
  project's conventions have evolved.
- **Shared communication channel.** Shadow judges read the same files the
  builder writes. No in-memory handoff, no coupling.
- **Derived indexes over canonical files.** `memory.sqlite` is rebuildable
  from Tier 1 files. If someone deletes the database, nothing important is
  lost. If someone deletes a file under `rules/`, we have a problem — so
  rules live in git.

This is the substrate on which the memory layer (section 12) and the eval
suite (future) are built.

---

## 12. Memory: the layer above guides and sensors

*Scope note: the full memory system is beyond alpha. Documenting the shape
so the alpha pieces slot into place when the later build arrives.*

Three tiers, each with a different retrieval pattern and a different
authority:

```
 ┌──────────────────────────────────────────────────────────────┐
 │  Tier 3 — in-context working memory                          │
 │  (whatever the current run is carrying; dies at run end)     │
 └──────────────────────────────────────────────────────────────┘
                              ▲
                              │ promote at run boundaries
                              │
 ┌──────────────────────────────────────────────────────────────┐
 │  Tier 2 — SQLite, derived, rebuildable                       │
 │  lessons │ decisions │ episodic traces │ semantic index       │
 │  (FTS5 + optional sqlite-vec; query-friendly)                │
 └──────────────────────────────────────────────────────────────┘
                              ▲
                              │ promote via PR review
                              │
 ┌──────────────────────────────────────────────────────────────┐
 │  Tier 1 — filesystem, git-tracked, human-editable            │
 │  constraints.md │ taste.md │ AGENTS.md │ ast-grep rules       │
 │  (canonical source of truth)                                 │
 └──────────────────────────────────────────────────────────────┘
```

One MCP interface exposes four operations, regardless of which tier the
storage lands in:

```
recall(query, scope)  — retrieve relevant memories
record(type, content, tags) — write a new memory
promote(id, target_tier) — raise a lesson to a rule (via PR)
forget(id) — remove (with caution)
```

**Scopes** are explicit:

- `project` — current repo
- `user` — your cross-project personal rules
- `workflow` — specific to a given workflow (ridgeline vs a hall-pass
  generator have different taste)

Scoping is the thing every existing coding-agent memory system gets wrong:
either everything is project-scoped and nothing transfers, or everything
is user-scoped and projects pollute each other. Explicit scopes with
explicit promotion avoid both failures.

---

## 13. Guides and sensors: the 2×2

Every part of a harness-backed workflow lives in one of four quadrants.
This is Böckeler's framing; foundry names it and builds primitives for
each.

```
              ┌────────────────────────┬────────────────────────┐
              │  GUIDE (feedforward)    │  SENSOR (feedback)     │
              ├────────────────────────┼────────────────────────┤
 COMPUTATIONAL│  LSP diagnostics,       │  linters, typecheck,   │
              │  type stubs in context, │  test suites, ast-grep,│
              │  codemod tools          │  dependency rules      │
              ├────────────────────────┼────────────────────────┤
 INFERENTIAL  │  AGENTS.md, skills,     │  LLM-as-judge,         │
              │  constraints.md,        │  adversarial evaluator,│
              │  taste.md, few-shots    │  semantic drift check  │
              └────────────────────────┴────────────────────────┘
```

Foundry's map to the quadrants:

- **Computational guides** — tools passed into agent configs (LSP-backed
  lookups, codemod helpers, schema readers). The harness injects them.
- **Computational sensors** — `foundry-verify` MCP (future); computational
  Tools called from adversarial evaluators; structural tests in the check
  command.
- **Inferential guides** — `constraints.md` and `taste.md` fed into agent
  system prompts. Skills and AGENTS.md files. Retrieved documentation.
- **Inferential sensors** — `adversarial` composite wrapping a judge;
  `shadow_eval` running a parallel evaluator; ensemble synthesizer
  catching divergence.

The 2×2 is not decoration; it dictates where a new primitive belongs. If
you're tempted to add "something that runs alongside and watches the
builder," it goes in the inferential/sensor quadrant, and you should reach
for `shadow_eval` before inventing a new primitive.

---

## 14. Vocabulary construction: how users compound complexity

This is where the recursion pays off.

A user builds a workflow. It turns out to be useful. They package it and
use it *as a primitive* in the next workflow. The toolkit grows. The
thinking about what's possible grows.

```mermaid
flowchart TD
    P[Primitives<br/>step, agent, sequence, parallel,<br/>branch, loop, map, with_feedback,<br/>shadow_eval, checkpoint]

    P --> C1[Stdlib composites<br/>ensemble, adversarial,<br/>research_cycle, refine_loop]

    C1 --> U1[Your block:<br/>research_then_write<br/>shape → spec → plan]

    C1 --> U2[Your block:<br/>migration_per_file<br/>map + per-file verify]

    U1 --> W1[Your workflow:<br/>book_chapter_pipeline<br/>outline → write → edit → fact-check]

    U2 --> W2[Your workflow:<br/>db_migration<br/>plan → per-table migrate → validate]

    W1 --> V[Your team's vocabulary<br/>of named patterns]
    W2 --> V

    V --> N[Shared between projects<br/>published as @your-org/ packages]

    N --> O[Someone else's primitive<br/>in their own workflow]
```

At every level, the thing has the same shape: a `Step<I, O>`. Your
`book_chapter_pipeline` plugs into a `sequence` the exact same way `step`
or `sequence` itself does. There is no second-class citizenship. Your
pattern is a peer of foundry's patterns.

This is the mechanism that made Lisp macros, React components, and Unix
shell functions transformatively powerful: **the user's working
vocabulary is not fixed to what the designer shipped**. It grows with
use.

### The rule for what belongs where

Every proposed addition to foundry core answers one question:

> *Can this be expressed in user-space with existing primitives?*

| Answer | Where it belongs |
|--------|------------------|
| No, it is an irreducible degree of freedom | **Core primitive** |
| Yes, but it is useful enough to name | **Standard library composite** |
| Yes, and it is specific to your project | **Your block** |
| Yes, and it is specific to your workflow | **Inlined in the workflow** |

Joints go in core. Grips go in the library. Claws are what users build.

If the standard library is growing large, the primitive layer is probably
too weak. If the primitive layer is growing large, someone is adding
conveniences that belong in the library. Pressure-test every addition at
the boundary.

---

## 15. A complete example: compounding complexity

Here is a worked example of compositional recursion in action — a user
building a book-writing workflow by composing up from foundry primitives
through stdlib composites into their own blocks into a full workflow.

### Layer 0: leaf steps (user-authored)

```ts
const fetch_references = step({ id: 'fetch_references', ... })
const format_citation = step({ id: 'format_citation', ... })
```

### Layer 1: agents

```ts
const researcher = agent({ id: 'researcher', harness: 'claude-code', ... })
const writer = agent({ id: 'writer', harness: 'claude-code', ... })
const editor = agent({ id: 'editor', harness: 'claude-code', ... })
const fact_checker = agent({ id: 'fact_checker', harness: 'claude-code', ... })
```

### Layer 2: compose adversarial (stdlib composite wrapping agents)

```ts
const edit_pass = adversarial({
  id: 'edit_pass',
  worker: writer,
  evaluator: editor,
  max_retries: 3,
})
```

### Layer 3: user's block (composite of composites)

```ts
const research_then_write = (id: string) => sequence({
  id,
  steps: [
    fetch_references,
    researcher,
    edit_pass,            // ← a composite used as a step
    fact_checker,
  ],
})
```

### Layer 4: user's workflow (block applied across a list)

```ts
const book_chapter_pipeline = map({
  id: 'book_chapter_pipeline',
  over: (input: { chapters: string[] }) =>
    input.chapters.map((topic) => ({ topic })),
  body: research_then_write('chapter'),   // ← block used inside map
})
```

### Layer 5: higher-level workflow with shadow evaluation

```ts
const book_build = sequence({
  id: 'book_build',
  steps: [
    checkpoint({ id: 'before_book' }),
    shape_book,
    specify_book,
    shadow_eval({
      id: 'write_with_shadow_review',
      main: book_chapter_pipeline,        // ← the whole pipeline above
      judge: coherence_reviewer,          // ← inferential sensor
    }),
    format_for_publication,
  ],
})
```

What just happened, visually:

```
book_build (sequence)
├── checkpoint
├── shape_book (agent)
├── specify_book (ensemble)
│   ├── specialist_completeness (agent)
│   ├── specialist_clarity (agent)
│   ├── specialist_pragmatism (agent)
│   └── synthesizer (agent)
└── write_with_shadow_review (shadow_eval)
    ├── MAIN: book_chapter_pipeline (map)
    │   └── body: research_then_write (sequence, × N chapters)
    │       ├── fetch_references (script)
    │       ├── researcher (agent)
    │       ├── edit_pass (adversarial)
    │       │   ├── worker: writer (agent)
    │       │   └── evaluator: editor (agent)
    │       └── fact_checker (agent)
    └── JUDGE: coherence_reviewer (agent)
        └── reads .foundry/run/<id>/phases/*/output.json
```

Every node in that tree is a `Step<I, O>`. The engine walks it with the
same `run()` function at every level. The workflow is
JSON-serializable via `describe()`, editable in mindustry, and
runnable through any harness that honors the agents' requested
capabilities.

**This is the compounding.** Each layer is a named pattern. Each pattern
is composed from patterns beneath it. Each layer can be developed,
tested, and reused independently. The vocabulary at layer 5 is richer
than at layer 2, and it was grown — not granted.

---

## 16. Putting the pieces in motion

A single run, end to end:

```mermaid
sequenceDiagram
    participant User
    participant CLI as foundry CLI / user script
    participant Ctx as Context
    participant Eng as Engine
    participant HCC as harness-claude-code
    participant CP as claude --print
    participant FS as .foundry/run/ID/
    participant Bus as event bus

    User->>CLI: run book_build
    CLI->>Ctx: create_context({ harnesses, budget, cwd })
    CLI->>Eng: run(book_build, input, ctx)
    Eng->>Bus: step_start(book_build)

    Eng->>Eng: sequence interprets children
    Eng->>FS: checkpoint: git tag 'before_book'

    Eng->>HCC: execute(shape_book)
    HCC->>CP: spawn with --skill shaper
    CP-->>HCC: stream JSON events
    HCC->>Bus: step_progress, tool_call, token_usage
    CP-->>HCC: message_stop
    HCC->>Eng: Result<shape>
    Eng->>FS: write shape.json

    Eng->>Eng: ensemble (parallel + synth)
    par specialists in parallel
        Eng->>HCC: execute(specialist_completeness)
    and
        Eng->>HCC: execute(specialist_clarity)
    and
        Eng->>HCC: execute(specialist_pragmatism)
    end
    Eng->>HCC: execute(synthesizer)

    Eng->>Eng: shadow_eval
    par main and judge in parallel
        Eng->>HCC: execute(book_chapter_pipeline)
        HCC->>FS: write phases/*/output.json
    and
        Eng->>HCC: execute(coherence_reviewer)
        HCC->>FS: read phases/*/output.json
        HCC->>FS: write verdict.json
    end

    Eng->>FS: read verdict.json
    alt verdict: approve
        Eng->>HCC: execute(format_for_publication)
    else verdict: veto
        Eng->>FS: git reset --hard 'before_book'
        Eng->>Bus: step_error(book_build)
    end

    Eng->>Bus: workflow_end
    Eng->>CLI: Result<book>
    CLI->>User: exit 0 / print output
```

Every arrow in that diagram is either:
- a function call inside foundry (engine ↔ harness, harness ↔ tool), or
- an event emitted to the bus, or
- a read or write on the filesystem.

There is no hidden channel. There is no magic. The whole system is
inspectable — by attaching a subscriber to the event bus, by `cat`-ing
files under `.foundry/run/`, by `git log`-ing `.foundry/rules/`.

---

## 17. North star, restated

Foundry is the articulation layer. It gives you a small set of primitives
whose shape composes without loss. The primitives are joints. The stdlib
composites are named grips. The workflows are purpose-built claws. The
harnesses are the musculature. Mindustry is the control cockpit.

A user who, six months after release, builds a workflow nobody anticipated
and shares it as a package that other users import as a primitive in *their*
workflows — that is the success condition. Not downloads. Not stars. Not
benchmark scores.

**Vocabulary construction by people who aren't us.**

The claw is what the user builds. Foundry is the substrate. Build that.
