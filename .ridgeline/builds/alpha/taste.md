# Foundry — Alpha Taste

*Preferences that shape the code but are not hard gates. The builder follows
them unless there is a concrete reason not to, and notes any deviation in the
handoff. Taste below is for code, since alpha ships no UI. Visual taste for
mindustry is in `design.md` and will be exercised in a later build.*

## Code voice

- **Small functions with descriptive names.** A function with five
  unrelated responsibilities is five functions. Lines of code is not the
  metric; cohesion is. A 40-line function that does one thing cleanly is
  better than three 10-line functions that thread a common variable.
- **Data flows visibly.** Avoid hidden threading through module-level
  state. A reader should trace a value by following explicit parameters
  from the call site to its use.
- **Types carry meaning.** `HarnessName` is not `string`; `StepId` is
  not `string`. Use branded or nominal typing where identity matters.
- **Modules named for their domain, not their pattern.**
  `phase/graph.ts`, not `utils/scheduler.ts`. `engine/run.ts`, not
  `core/orchestrator.ts`.
- **Tests read as prose.** `describe("sequence", () => { it("short-circuits
  on first failure", ...) })`. No `test_1_1_subcase_a`.
- **Comments explain why.** If a comment says *what* the code does,
  delete it and rewrite the code so the why is obvious and the what
  falls out.

## Composition shape

- **Functional composition over chainable builders.** Primitives are
  factory functions that return plain `Step` values. No
  `.chain().then().pipe()` fluency. If you find yourself wanting a
  fluent API, write a composite instead.
- **Data first, behavior second.** A `Step` is a value you can serialize,
  inspect, and reason about. The engine interprets it. The step itself
  is not an object with methods; it is a record of intent.
- **One way to do each thing.** Don't ship `sequenceStrict` *and*
  `sequenceWithFallback`. Either sequence short-circuits (it does) and
  fallback is a composite pattern, or it doesn't and you introduce a
  second primitive with a justification. Not both.
- **Recursive primitives are the same substance at every scale.** A
  nested composite in a descriptor tree looks the same as a leaf at its
  level of the tree. Do not special-case "composite node" vs "leaf
  node" in the rendering, the serialization, or the engine. The
  uniformity is the feature.

## Types

- **Prefer precise types over permissive ones.** A function that takes
  `readonly Step<I, O>[]` is clearer than one that takes `any[]`. Use
  `readonly` on inputs by default; mutate only when measured necessary.
- **Derive types from schemas where possible.** `zod`'s `z.infer<typeof
  schema>` keeps the runtime validator and the static type in sync.
- **Tagged unions over boolean flags.** A `Verdict = { verdict: 'pass'
  } | { verdict: 'fail', feedback: string }` carries the intent in its
  shape; `{ passed: boolean, feedback?: string }` loses the invariant
  that feedback only exists on failure.
- **Avoid `unknown` as an escape hatch in core.** Core types are the
  contract; `unknown` belongs at adapter boundaries (tool results from
  the provider wire, serialized descriptor config before hydration).

## Error handling

- **Errors are values.** A failure is `{ ok: false, error: StepError }`,
  not a throw. The engine never catches exceptions from user code
  because user code never throws; it returns a Result.
- **Typed variants over string discrimination.** `StepError` is a
  tagged union. Pattern-match on `error.kind`.
- **Errors carry enough to debug from a log line.** Step id, phase,
  input schema name, harness name, original cause. A single log entry
  should tell a reader what failed and where; chasing causality should
  not require re-running with verbose mode.
- **Do not catch and re-throw.** If you catch, you handle (map to a
  typed error, emit an event, recover). If you cannot handle, do not
  catch.

## Tests

- **Write tests that read as specification.** A reader should be able
  to skim the `describe` / `it` tree and understand what the primitive
  promises.
- **Test the contract, not the implementation.** If the test breaks
  when you refactor the internal shape of a function without changing
  its behavior, the test is testing the wrong thing.
- **Mock harness before real harness.** Unit tests hit the mock. Real
  harness tests are integration; they are gated and run locally.
- **One assertion per test where possible.** Multiple assertions are
  fine when they describe one invariant (e.g. "the result is ok and
  value matches"), but not fine when they mix unrelated concerns.
- **Arrange-act-assert visible in every test body.** Blank-line
  separation between the three phases.

## API surface

- **Small and stable over large and convenient.** Every new public
  export is a maintenance commitment. When in doubt, leave it
  internal; export it later when a second use case forces the shape.
- **Don't optimize for the author; optimize for the third reader.**
  The person who uses this primitive six months from now should
  understand it from the type signature plus one example.
- **Re-exports at package entrypoints are deliberate.** `src/index.ts`
  lists public symbols explicitly; no `export *` from internal
  modules.
- **Version bumps communicate.** A minor version says "you can keep
  using the old thing"; a major says "you cannot." Respect the
  contract; don't minor-bump something that breaks callers.

## Logging and events

- **Events are structured, not textual.** `ctx.emit({ type: 'step_start',
  step_id, phase, ts })`, not `ctx.logger.info('starting step 3')`.
- **Levels are four: trace, debug, info, warn, error.** No custom
  levels, no "critical," no "fatal" (a fatal failure is an error plus
  process exit, handled at the top level).
- **Prefer events for state, logs for narrative.** Events say what
  happened; logs explain why when the answer is not obvious.
- **Never log inputs that may contain secrets.** An agent's system
  prompt can reach dozens of KB; never log it verbatim.

## Dependencies

- **Prefer Node built-ins.** `fetch`, `fs/promises`, `crypto.webcrypto`,
  `AbortController` all ship. Reach for an external package only when
  a built-in genuinely does not do the job.
- **Avoid transitive sprawl.** A one-dependency package that pulls in
  forty transitives is worse than three lines of inline code.
- **Pin by minor version in `package.json`.** Let patches float.

## Whitespace and formatting

- **Two spaces per indent.** (TypeScript convention.)
- **Trailing commas on multi-line literals.** (Cleaner diffs.)
- **Single quotes for strings; backticks for interpolation.** Double
  quotes only where JSON requires them.
- **Line length soft limit 100, hard limit 120.** Soft-wrap long
  prose in JSDoc; break long function signatures across lines.
- **Import order:** Node built-ins, then external packages, then
  workspace packages (`@foundry/*`), then relative imports. Blank
  line between groups. Enforced where oxlint supports it.

## Documentation

- **JSDoc is for consumers.** It describes the contract, shows an
  example, and links to related symbols. It is not the place for
  implementation notes.
- **Implementation notes live in code comments.** Inside the function,
  before the tricky block, one sentence explaining the non-obvious
  choice.
- **Package READMEs assume a reader who has not opened the source.**
  They install, they paste an example, they run. Only then do they
  read the API reference.
- **No marketing prose.** "Simple, powerful, flexible" says nothing.
  Replace with the specific thing that is simple, powerful, or
  flexible.

## Commit hygiene

- **Imperative subject, ≤50 characters.** "add ensemble composite,"
  not "added" or "adds" or "ensemble composite stuff."
- **Body wraps at 72.** One blank line between subject and body.
- **Body explains why.** The diff shows what. The commit message
  answers the question a reviewer will ask six months from now.
- **One logical change per commit.** Refactors and feature adds are
  separate commits even when they land in the same PR.

## North star for code taste

The test for every code decision: **does this feel like a small,
legible piece of a larger coherent whole?**

Not clever. Not maximally abstracted. Not a personal best. Just a
piece that a contributor can read in under a minute and understand,
a piece whose types carry the intent, a piece whose tests would
catch the obvious mistake, and a piece that plays nicely with the
pieces around it.

If a reviewer reads a function and says "this is clear, I know what
this does, I know how it fits," the taste is right. If they say
"this is clever, but I'm not sure where it fits," back to the
drawing board.
