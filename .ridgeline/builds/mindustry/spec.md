# Mindustry — Build Spec

*What the mindustry build delivers, expressed as outcomes and verifiable
acceptance criteria. Mindustry is the authoring and monitoring UI for
foundry workflows. It depends on the alpha build's shipped packages
(`foundry-core`, `harness-mock`, `harness-claude-code`,
`workflows-standard`) and introduces no new substrate. The four-layer
invariant from alpha stays intact; this build adds a fifth surface — a
browser canvas — that reads the existing descriptor format and
subscribes to the existing event stream.*

## §1 Packaging and placement

Deliver three new packages in the existing pnpm workspace. They do not
alter any alpha package's public API; they consume it.

- `packages/mindustry-server` — a Node sidecar. Spawns from the
  `foundry` CLI (new subcommand `foundry ui`), owns filesystem access
  and the engine bridge, serves a single WebSocket plus a static
  bundle of the browser app.
- `packages/mindustry-ui` — the browser application. TypeScript, ESM,
  React 19, React Flow v12. Builds to a static bundle consumed by the
  server.
- `packages/mindustry-protocol` — the typed message schema shared by
  server and UI. Zod schemas, inferred types, no runtime logic. Both
  sides import from here; this is how we keep the wire format honest.

The alpha packages stay unchanged at their published major versions.
A new minor export, `foundry-core/introspect`, is the only public
addition (see §9).

**Acceptance**

- `pnpm install && pnpm build && pnpm test` still exits 0 from a fresh
  clone after the three new packages land.
- `pnpm --filter mindustry-server exec foundry ui --no-open` boots a
  local server bound to `127.0.0.1:<ephemeral>`, prints the URL, and
  serves the UI bundle.
- The server refuses to bind a non-loopback interface in alpha-
  mindustry scope. An explicit `--host 0.0.0.0` flag exists but is
  documented as "not recommended; see §hardening."
- Launching `foundry ui` with no workflow argument opens the UI in
  "pick a workflow" mode, not a blank canvas.
- `@foundry/mindustry-protocol` publishes as its own package so
  external tooling (third-party engines, future IDE plugins) can reuse
  the types without pulling the server.

## §2 The local server sidecar

`mindustry-server` is the single process that owns the filesystem and
the engine. The browser holds no authority; every write round-trips
through the server.

**Responsibilities:**

- Resolve a workflow path from CLI args or UI selection.
- Read/write the YAML descriptor via `node:fs/promises`.
- Watch the workflow file plus adjacent `.ts` constructors with
  `chokidar` v4; debounce 100ms; tag every write with an origin id so
  watcher echoes are ignored.
- Instantiate `foundry-core`'s engine on demand, stream events back to
  the browser.
- Mediate run control: start, abort, pause (if the engine exposes a
  pause hook in a future build; §13).
- Serve the UI bundle over HTTP and the event channel over WebSocket
  on the same port.

**Acceptance**

- A stubbed filesystem test proves that writing the descriptor from
  the UI triggers zero watcher callbacks (loopback suppression works).
- Externally editing the YAML file (simulated with `fs.writeFile`)
  produces a single `file_changed` message to the browser within 200ms.
- `/healthz` responds 200 with JSON `{ status: 'ok', version }`.
  Machine-readable; used by the UI on reconnect.
- The server process exits cleanly on SIGINT; all open WebSockets are
  drained with a close frame carrying `{ kind: 'server_shutdown' }`.
- Binding fails with a typed message ("port in use, try --port")
  rather than a stack trace.

## §3 The browser application

A single-page React 19 app. No router — the URL encodes the active
workflow path and run id as query params. Bundle size budget: 500KB
gzipped for first paint.

**Features:**

- Boot screen picks a workflow file from a server-enumerated list of
  recently-used + current-directory candidates. "Open elsewhere" uses
  the File System Access API where available, falls back to typing a
  path.
- Canvas view: the factory graph renders the loaded descriptor.
- Inspector panel: selection shows the step's config, schema,
  descriptor fragment, and live state.
- Run controls: run, abort, step (run one level in a composite),
  replay from checkpoint.
- Event log: structured, filterable by step id and event kind.

**Acceptance**

- Fresh load to interactive canvas in <1s on a locally-running
  dev-grade machine, measured by Playwright.
- Offline mode: opening the app with the engine unreachable renders
  the loaded descriptor read-only, surfaces an honest banner
  ("engine offline — editing disabled"), and reconnects automatically
  when the server returns.
- The UI never throws to the console. Unhandled errors render an
  in-app error card with a copy-stack button and a link to reload.
- A fresh page load with a 200-node workflow hits 30fps sustained
  pan/zoom on an M2-class machine.

## §4 The graph canvas

The canvas is **React Flow (`@xyflow/react` v12)** inside a React 19
tree. Nodes, edges, handles (sockets), minimap, controls, and the
grid background are all React Flow primitives; every one of them is
custom-styled so the canvas feels like a factory, not a diagram
editor. The choice matters: a workflow graph *is* a node-and-edge
system, React Flow's model maps to foundry's descriptor 1:1
(`nodes[]`, `edges[]`, handles per socket, typed connections), and
its built-in primitives save the several thousand lines of
pan/zoom/selection/connection-validation code a hand-rolled canvas
would require. The Mindustry feel comes from custom `nodeTypes`,
custom `edgeTypes`, heavy CSS, and a small amount of SVG motion —
not from a game engine.

**Features:**

- Root component: `<ReactFlow>` configured with `fitView`, snap-to-
  grid (16px), `panOnScroll`, `selectionOnDrag`, and
  `connectionMode="strict"` so that only matching source/target
  socket types can be wired.
- Built-in overlays: `<MiniMap>` docked top-right, `<Controls>`
  docked bottom-right, `<Background variant="lines" gap={16}>` for
  the visible grid. All three are styled via CSS custom properties
  against the design tokens; none are used at their stock defaults.
- Custom node types: one React component per `kind` — `ScriptNode`,
  `AgentNode`, `CompositeNode`, `CheckpointNode`. Each component
  renders the chassis silhouette (SVG), the decal (SVG), the status
  dot, the label, and one or more `<Handle>` elements for sockets.
  New primitives ship with their own component; there is no generic
  renderer.
- Custom edge types: `ScalarEdge`, `ArrayEdge`, `StreamEdge`,
  `MismatchEdge`, `BoundaryEdge`. Each is a React Flow `EdgeProps`
  consumer that returns a styled SVG `<path>` plus, for live runs, a
  `<g>` with small square token elements driven by `<animateMotion>`
  along the path.
- Selection: React Flow's built-in selection state drives a 3px
  alert-orange outline via `[data-selected]` CSS. Marquee multi-
  select is the built-in `selectionOnDrag`. No drop shadow.
- Zoom-out preserves identity: nodes read the current zoom level
  from `useStore(state => state.transform[2])` and hide their label
  below 0.5x while keeping silhouette and status dot visible.
- Connection validation: `isValidConnection` on `<ReactFlow>`
  consults the descriptor's source/target socket schemas via
  `validate_descriptor` (§9); incompatible connections render the
  edge preview as `MismatchEdge` and reject on drop with a typed
  inline error.

**Acceptance**

- Pan/zoom performance: `e2e/perf-canvas.spec.ts` generates a
  200-node graph, records a 10-second pan, and asserts ≥30fps
  (≤33ms median frame time) measured via Playwright's
  `browser.startTracing` performance timeline.
- Screenshot tests (§11) cover: empty canvas, single node of each
  kind, three kinds side-by-side, dense 50-node graph, 200-node
  graph at fit-to-viewport zoom, and the minimap/controls/grid
  overlays at their default positions.
- Keyboard: React Flow's built-in `deleteKeyCode`, `selectionKeyCode`,
  and `multiSelectionKeyCode` are configured; arrow keys nudge
  selection by one grid cell (custom handler); `f` fits to viewport
  via `useReactFlow().fitView()`; `g` toggles grid snap; `/` focuses
  the palette filter; `?` opens a keybindings overlay.
- Right-click on a node opens a context menu with kind-specific
  actions (edit config, duplicate, replace with …, extract to
  schematic). The default browser context menu is suppressed only
  inside the React Flow viewport.

## §5 Node and edge vocabulary

Every visual element reads from the descriptor. Adding a new primitive
in `foundry-core` automatically appears in the palette once it is
registered with `list_registry` (see §9); there is no hand-curated UI
catalog.

**Node silhouettes by kind** (each rendered as an SVG inside a React
Flow custom node component):

- `script` — square chassis SVG with a bevel cut in the upper-left
  corner; inset chamber shows a four-tooth gear that rotates via
  `transform: rotate` while the node is `running`. Read as "machine."
- `agent` — hexagonal chassis SVG, center iris sigil, decal color
  (top 3px bar) indicates the harness (teal for claude-code, slate
  for mock).
- `composite` — rounded-square chassis SVG with a 3×3 sub-chamber
  grid hint. Border SVG is 3px (leaves are 2px). Double-clicking a
  composite node calls `useReactFlow().setNodes()` with the
  descendant descriptor's nodes and edges (zooming into its
  interior).
- `tool` — rendered as a small circular hub appended to an `AgentNode`
  via a `<Handle position="bottom">`-adjacent decoration, not as a
  standalone React Flow node.

**Edge styles by payload shape** (each a custom React Flow
`EdgeProps` component returning an SVG path):

- `ScalarEdge` — solid line, 2px, mint stroke.
- `ArrayEdge` — dashed line, 2px, teal stroke, 8px dash / 4px gap.
- `StreamEdge` — double line, 2px each stroke with 3px gap, indigo.
- `MismatchEdge` — hot-red solid, pulsing at 2Hz via CSS keyframe.
- Live token decoration: when the source node is in `producing`
  state, the edge component renders 3-5 small square `<rect>`
  tokens inside a `<g>` animated by SVG `<animateMotion>` along the
  same path returned by React Flow's `getBezierPath()`. Tokens move
  at ~60px/s; new tokens spawn every 500ms.

**Acceptance**

- Each primitive in `workflows-standard` has a visual fixture: a
  screenshot of its rendered node in each of the seven status states
  (idle, ready, running, producing, waiting, failed, succeeded).
- The sprite layer is data-driven: a test iterates `list_registry()`
  and asserts every entry produces a renderable sprite without a
  hand-coded mapping.
- Status-dot color matches the design tokens (see `design.md`) with
  an in-test assertion reading the rendered pixel.

## §6 Palette and composition

The palette is the build menu. It lists every primitive and composite
available in the active `HydrationRegistry`, plus any schematics the
user has saved.

**Features:**

- Category rail: `primitives`, `composites`, `schematics`, `custom`.
  Matches Mindustry's tabbed block menu.
- Filter: typeahead over name + doc summary, populated from
  `list_registry()`.
- Drag a palette item onto the canvas: React Flow's `onDrop` handler
  fires, the new node is added via `useReactFlow().addNodes()`, grid
  snap aligns it, and the descriptor mutation round-trips through
  the server.
- Drag an edge from a source `<Handle>` to a target `<Handle>`:
  React Flow fires `onConnect` after `isValidConnection` passes; if
  schemas are compatible, the edge commits; if not, the edge preview
  renders as `MismatchEdge` and the drop is rejected with a typed
  inline error.
- Drag-select a subgraph + "save as schematic": extracts a sub-
  descriptor, persists under `~/.foundry/schematics/<slug>.yaml`,
  emits a shareable base64 string (see §10).

**Acceptance**

- Adding a new primitive in `workflows-standard` (with a `describe()`
  hydrator entry) causes it to appear in the palette on next page
  load, with no mindustry-side change.
- Edge drag: ten unit tests cover the compatibility matrix for scalar
  vs array vs stream outputs against matching and mismatched inputs.
- Saving and re-loading a schematic preserves internal wiring exactly
  (tested via descriptor equality).

## §7 Live monitoring

Running a workflow from the UI streams events back in real time. The
canvas animates; the event log fills.

**Features:**

- Run button in the HUD fires `run_start` over the WebSocket; the
  server calls `run_with_stream` in `foundry-core`; the canvas enters
  live mode.
- Node status transitions reflect `step_start` → `running` → `step_end`
  with `succeeded` or `failed`. `producing` is a sub-state of `running`
  triggered by `step_progress` payloads that carry output bytes.
- Budget meter at the HUD top shows current burn vs. configured
  limit, color-interpolated from teal (idle) through orange (active)
  to red (near limit). Always visible. Never buried.
- The currently-executing node pulses at the 2-second breathing
  rhythm specified in `design.md`. Tokens flow along its outgoing
  edge once the first `step_progress` with output arrives.
- Abort: a large red "STOP" button, always visible in the HUD. Fires
  `run_abort` over the WebSocket; the server calls `ctx.abort.abort()`;
  every step resolves to `UserAborted` within 5 seconds per alpha
  constraints.
- Replay mode: after a run completes, a scrubber appears at the
  bottom of the canvas. Dragging it re-plays the captured event
  stream against the canvas; node states, token counts, and edge
  flow animate in order. The canvas remains editable outside replay
  mode; replay is an overlay, not a lock.

**Acceptance**

- End-to-end test: load `examples/ensemble-synth`, run against the
  mock harness, assert that the canvas visits the correct sequence
  of node states and that the event log captures all `step_start` /
  `step_end` events in order.
- Abort test: run the same example, click STOP mid-run, assert every
  node returns to `idle` within 5 seconds and the last event logged
  is `UserAborted`.
- Replay test: re-open a completed run, scrub to 50%, assert the
  canvas renders the state recorded at that timestamp.

## §8 File sync and round-trip

The YAML descriptor on disk is the source of truth. The `.ts`
constructor, when present, is a one-way author path. Mindustry never
rewrites `.ts` files in alpha-mindustry scope; the "extract to YAML"
operation is the only bridge.

**Features:**

- Save: UI mutations buffer into a Yjs doc; a debounced (250ms)
  serializer writes canonical YAML through `eemeli/yaml` v2 in
  document mode. Comments, key order, and anchors are preserved.
- Load: on file-changed notification, the server re-parses, diffs
  against the in-memory descriptor, and pushes a structural diff to
  the UI. If the UI has unsaved buffered edits, a banner prompts
  `[reload] [keep my edits] [diff]`; auto-reload only when clean.
- Extract to YAML: a `.ts` workflow file with a single exported
  constructor is resolved in a sandboxed worker, `describe()` is
  called, and the result is written as YAML next to the source with
  a `.foundry-generated.yaml` suffix. The `.ts` file is not modified.
- New node from UI: inserted directly into the YAML; no `.ts` emit.
  If the user wants the `.ts` form, they run `foundry compile` (a
  separate command outside mindustry's scope, §13).

**Acceptance**

- Round-trip test: load a fixture YAML, open it in the UI headless
  (Playwright), mutate (add a node, delete an edge, rename a step),
  save, re-load, diff. Structural equality in both directions.
- Comment preservation test: a fixture YAML with comments on keys
  and on list items round-trips byte-identical through a UI edit
  that does not touch those keys.
- External-edit conflict test: open a workflow, make an in-UI edit
  without saving, then `fs.writeFile` an external change; assert
  the banner appears with the three-button choice and that
  `[keep my edits]` preserves the UI buffer verbatim.
- Extract-to-YAML test: the three `examples/` workflows each produce
  a descriptor that re-hydrates to a workflow whose run output
  equals the `.ts` path's output.

## §9 Engine bridge API

The server calls a small set of new foundry-core exports under
`@foundry/foundry-core/introspect`. This module is additive;
importing anything else from foundry-core remains unchanged.

**Exports that must exist:**

- `list_registry(registry: HydrationRegistry): { primitives:
  PrimitiveInfo[]; composites: CompositeInfo[] }` — returns every
  registered kind with its id, schemas (as JSON Schema), and a doc
  summary read from JSDoc.
- `validate_descriptor(descriptor: StepDescriptor, registry:
  HydrationRegistry): Result<void>` — dry-run hydration; returns
  `SchemaViolation` without instantiating side-effecting resources.
- `run_with_stream(step: Step<I, O>, input: I, ctx: Context):
  { events: AsyncIterable<ProviderEvent>; result: Promise<Result<O>>;
  abort: () => void }` — a pull-based async iterable over the event
  stream in addition to `ctx.emit`. The iterable completes when the
  run terminates.
- `diff_descriptors(a: StepDescriptor, b: StepDescriptor):
  DescriptorDiff` — structural diff used by the reload banner.
- `step_progress` payload gains optional fields: `tool_calls?`,
  `tokens_in?`, `tokens_out?`, `budget_remaining?`. No new
  `ProviderEvent` variants — the alpha cap of 8 holds.

**Acceptance**

- Contract test in `foundry-core` confirms `ProviderEvent.variants`
  is still 8 after the `step_progress` payload extension.
- Unit tests for `list_registry` iterate a mock registry with every
  primitive and composite.
- `validate_descriptor` tests: valid descriptor returns ok; unknown
  kind, bad schema, missing child, over-arity all produce the
  matching `SchemaViolation`.
- `run_with_stream` test: run an ensemble against the mock harness,
  drain the async iterable, assert events arrive in order and the
  terminal `result` promise resolves with the final output.
- `abort()` on the return value triggers `ctx.abort.abort()`; the
  result resolves to `UserAborted` within 5 seconds.

## §10 Schematics

A schematic is a reusable subgraph. The feature is shameless prior art
from the game: users select nodes, save, and get a string they can
paste anywhere to re-instantiate.

**Features:**

- "Save as schematic" on any selection: extracts a well-formed
  `StepDescriptor` with dangling inputs/outputs exposed as named
  ports. Saved YAML lives under `~/.foundry/schematics/<slug>.yaml`.
- Export string: the YAML is deflate-compressed and base64-encoded.
  Prefix `foundry-schematic-v1:`. Decodable anywhere.
- Import: paste a schematic string into the palette search box; the
  string is decoded, validated via `validate_descriptor`, and added
  to the user's local schematic library.
- Preview rendering: a schematic string includes an embedded 256x128
  PNG thumbnail (generated at save time from a headless React Flow
  render via Playwright's `screenshot` API against the
  deterministic-mode canvas).
  Chat clients that auto-render image URLs can surface this; plain
  text paste fall-back is the string itself.

**Acceptance**

- Round-trip test: save a schematic from a running UI, copy the
  string, paste into a fresh UI session on a different workspace,
  assert the library entry exists and renders identically.
- Decode test: a malformed schematic string produces a typed
  `SchemaViolation` with the text "not a valid foundry-schematic".
- Size limit: a schematic over 2MB encoded (to prevent clipboard
  abuse) is rejected at save time with a clear error.

## §11 Visual regression testing

Mindustry is a UI; UI drift is silent. Visual regression is in the
check pipeline from day one, extending the existing `add-visual-
linting` skill scaffold. Screenshots are taken headless, against a
deterministic mock-harness event stream.

**Features:**

- Playwright `toHaveScreenshot` for per-state snapshots; goldens
  checked in under `packages/mindustry-ui/__screenshots__/`.
- Lost Pixel for PR-level diff review. Self-hosted config; no SaaS
  dependency.
- Deterministic rendering mode (`?deterministic=1`) disables all
  animations (CSS `animation: none !important` + React Flow
  `nodesDraggable={false}`), seeds random ids, pins React Flow's
  viewport via `fitView` against a fixed graph bounding box, and
  locks the browser viewport at 1440×900.
- Accessibility: `@axe-core/playwright` runs against the UI on every
  screenshot target; violations fail the suite.
- Browser MCP for human-in-the-loop review: the `add-browser-mcp`
  skill from `trailhead` registers the Playwright MCP in
  `.mcp.json`, so Claude can drive a live instance for
  exploratory checks during development.

**Acceptance**

- A snapshot exists for each of: empty canvas, single script node,
  single agent node, single composite node, all three kinds side by
  side, a 10-node ensemble mid-run, a 50-node graph, a failed-edge
  pulse frame.
- `pnpm check:visual` runs in CI on every PR that touches
  `mindustry-ui/` or `mindustry-server/`.
- Axe runs against every snapshot target; zero violations at
  severity `critical` or `serious`. Lesser violations are listed in
  the report but do not fail the suite (to avoid flake from third-
  party ARIA quirks).
- The CI job publishes a Lost Pixel review URL to the PR checks.

## §12 Success criteria

Mindustry's build is complete when all of the following are true:

1. `pnpm install && pnpm build && pnpm test && pnpm check:visual`
   exits 0 from a fresh clone.
2. `foundry ui` boots and loads `examples/ensemble-synth` from the
   alpha build, renders the factory graph, and runs it end-to-end
   against the mock harness with live state animation.
3. A workflow authored in the UI (drag three nodes, wire them, save)
   produces a YAML descriptor that `foundry-core`'s `hydrate()`
   accepts and runs correctly; the output matches what a hand-
   authored equivalent would produce.
4. The round-trip invariant from §8 passes on every fixture in
   `packages/mindustry-server/__fixtures__/`, including comment-
   preservation cases.
5. Running the ensemble example through the UI, aborting mid-run,
   and replaying the captured event log all succeed per §7
   acceptance.
6. Schematics round-trip (§10): export, paste in a fresh session,
   re-instantiate.
7. Visual regression: every §11 snapshot target has a golden; axe
   reports zero critical/serious violations.
8. Bundle size: the UI first-paint bundle is <500KB gzipped.
9. Engine overhead: live-mode rendering adds <2ms per event to the
   engine boundary measurement from alpha §4.
10. `foundry-core` exports `introspect` with the five additions from
    §9 and no other change to its public surface. `ProviderEvent`
    stays at 8 variants. `InvokeRequest` stays at 6 fields.
11. Documentation: every package has a README with install, quick-
    start, three working examples, and a screenshot. Every exported
    type in `mindustry-protocol` has a JSDoc block with `@example`.

## §13 Explicit non-goals

- No `.ts` source rewriting. Mindustry reads `.ts` workflows one-way
  via `describe()`; edits go to YAML only. A later build may add
  `foundry compile` for YAML → `.ts` emit, but it is out of scope
  here.
- No multi-user collaboration. The WebSocket is single-client; a
  second connection displaces the first with a banner on the
  displaced page.
- No authentication. Local-loopback only; `--host 0.0.0.0` exists but
  is documented as unsafe and prints a warning on startup.
- No hosted or cloud version. No telemetry. No accounts.
- No in-canvas code editor. Editing the prompt body of an agent opens
  a modal with a syntax-highlighted textarea (CodeMirror 6 read-
  mostly; writes land in YAML). Full IDE features are the user's
  editor's job.
- No Electron, Tauri, Wails, or native shell. A browser tab served
  by the local CLI is the shipping form.
- No graph auto-layout engine in alpha-mindustry. Grid snap plus
  explicit coordinates in the descriptor. Dagre / ELK / d3-dag is
  worth considering later but adds a dependency and hides a
  decision every user will eventually override.
- No remote engine support. The server and engine run in the same
  Node process. Remote engines are a later build; the protocol is
  designed to accommodate them but no remote transport ships.
- No token-level streaming. The alpha UI reflects step boundaries;
  token deltas flow to the event log but do not animate the canvas.
- No model provider management UI. Harness config is read-only in
  the inspector.
- No marketplace, registry, or auto-update for schematics. Share
  strings, copy-paste, manual save.
- No Python, no non-TS scripting. Same as alpha constraints.
- No "visual-first" state. The descriptor is authoritative; the UI
  is a view. If code and visual diverge, code wins.
