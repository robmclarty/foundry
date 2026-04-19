# Mindustry — Build Constraints

*Hard limits on the mindustry implementation. Everything in this
document is load-bearing; violating any of it breaks the contract.
The planner uses this document to scope and sequence phases. The
builder treats it as non-negotiable. Alpha constraints carry over
verbatim where they apply; this file adds the constraints specific
to a browser UI and a local-loopback sidecar.*

## Language and runtime

- **Server:** TypeScript 5.9+, strict mode. Node 22+. ESM only.
  Same as alpha.
- **Browser:** TypeScript 5.9+, strict mode. ESM only. Target
  Chromium / Firefox / Safari evergreen; no IE, no legacy Edge, no
  polyfills for `fetch`, `AbortController`, or `structuredClone`.
- **No JSX in `foundry-core` or any alpha package.** JSX lives only
  in `mindustry-ui`. The core remains Node+edge-runtime compatible.
- **No runtime type guards beyond Zod.** `mindustry-protocol` is the
  single source of wire schemas; both server and UI import inferred
  types, not parallel declarations.

## Monorepo placement

- **Three new packages, no renames.**
  - `packages/mindustry-server/`
  - `packages/mindustry-ui/`
  - `packages/mindustry-protocol/`
- **No Turbo, Nx, or other orchestrator.** Plain `pnpm -r`, matching
  alpha.
- **No new workspace groups.** All three sit alongside the existing
  `packages/` entries.
- **Every new package has a README.md, package.json with `exports`,
  tsconfig.json extending the root base, and a vitest suite.** Same
  skeleton as alpha.
- **`mindustry-protocol` has zero dependencies beyond zod.** It is
  consumed by both server and UI; any other import would force one
  side to carry runtime it doesn't need.

## Style (browser additions)

- **Functional React components only.** No class components. Hooks
  for everything. This matches the alpha's "no classes, no this, no
  extends" rule; the React ecosystem allows functional components
  fully, and classes are explicitly out.
- **snake_case for functions, PascalCase for components.** A React
  component is a type-like public export; it gets PascalCase.
  Hooks use `use_camel_case` prefix per React convention but
  internal helpers follow snake_case. This is the one exception to
  alpha naming; it is called out here so the linter knows what to
  allow.
- **No context for prop drilling.** React Context exists; it is
  used only for things that are genuinely app-wide (theme,
  WebSocket connection). Route state is URL-driven.
- **No global state stores (Redux, Zustand, Jotai, Recoil).** The
  descriptor is the state. Server pushes updates; the UI re-renders
  from the descriptor and the current run's event log. React state
  for ephemeral UI concerns only.
- **Yjs is the edit buffer, not the source of truth.** The UI
  mutates a Yjs doc mirror of the descriptor for undo/redo and
  loopback-safe writes; the YAML on disk is canonical.

## Architecture

- **Single-process server.** `mindustry-server` owns the filesystem
  and the engine. The browser never touches disk directly.
- **Loopback-only by default.** The server binds `127.0.0.1` unless
  `--host` is passed explicitly. A non-loopback bind prints a large
  red warning to stderr and sets a `X-Foundry-Unsafe-Bind: 1`
  header on every response.
- **One WebSocket, one connection.** A second client connection
  displaces the first; the displaced page renders a "disconnected"
  banner. No multi-user coordination.
- **No persistence beyond the workspace.** Run history lives in
  memory plus `.foundry/run/<run_id>/` on disk per alpha's
  convention. No database.
- **No cloud. No telemetry. No update check.** The server is a
  local tool with no outbound network calls.
- **Core has zero knowledge of mindustry.** `foundry-core` imports
  nothing from `mindustry-*`. The reverse is allowed. Enforced by
  the existing alpha dependency-check test.
- **The introspect module is additive.** `foundry-core/introspect`
  extends the public API without touching the types already
  exported from `foundry-core`. `ProviderEvent` stays at 8
  variants; `InvokeRequest` stays at 6 fields.

## Browser stack

Pinned. No debates after this point.

- **React 19.** Current LTS; required for suspense features used on
  load-screen.
- **React Flow (`@xyflow/react` v12)** for the canvas. The decision
  is load-bearing in the other direction from what you might
  expect: a workflow graph is already a node-and-edge structure,
  React Flow's primitives (custom nodes, custom edges, handles,
  minimap, controls, background, connection validation, selection,
  pan/zoom, fitView, snap-to-grid) map to foundry's descriptor 1:1,
  and the Mindustry feel is achieved through custom node/edge
  components plus heavy CSS — not through a game engine. Using
  React Flow saves the thousands of lines of primitive
  implementation that Pixi / Canvas / SVG would require and gets
  us out of the business of re-implementing things that are
  already solved.
- **No tldraw, Cytoscape, Rete, LiteGraph, Sigma, D3, plain SVG
  graph library, or PixiJS.** One canvas library; React Flow is it.
- **Vite 6+** for the dev server and production build. Same reasons
  everyone picks Vite.
- **CodeMirror 6** for any code-surface textareas (agent prompt
  body, inline tool input). Not Monaco (too large for a dev tool
  bundle).
- **No CSS framework.** Vanilla CSS with CSS custom properties for
  the design tokens. No Tailwind, no CSS-in-JS runtime, no styled-
  components. PostCSS only for autoprefixer + nesting.
- **No component library.** Every visible pixel is hand-authored
  against the design tokens. shadcn primitives are fine as un-
  styled headless scaffolds for dialogs/menus; every visible style
  is overridden.
- **Yjs** as the edit buffer, with origin tagging for loopback
  suppression.

## File watching and YAML round-trip

- **`chokidar` v4** for filesystem watching. Debounced 100ms.
  Editor-atomic-save patterns respected.
- **`eemeli/yaml` v2 document mode** for YAML round-trip. Preserves
  comments, key order, anchors. `js-yaml` is forbidden in this
  build (scalar-only round-trip is unacceptable).
- **Origin-tagged writes.** Every write the server emits is tagged
  with a UUID; the watcher ignores events whose path+mtime
  corresponds to an in-flight write. External writes are reported
  to the UI via `file_changed` with the full descriptor diff.
- **Conflict UX is non-destructive.** The UI never silently
  merges. A banner with three choices: reload from disk, keep
  current edits, show structural diff.

## Transport

- **Single WebSocket.** Server and UI exchange NDJSON-framed
  messages, each validated by a Zod schema imported from
  `mindustry-protocol`.
- **No SSE, no long-poll, no BroadcastChannel.** One protocol.
- **Message envelope is a discriminated union** keyed on `kind`.
  Unknown kinds are dropped with a warning log; never throw from
  unknown-message handling.
- **Auth:** none. Loopback trust is the boundary. A future remote-
  engine build introduces an auth layer; not this build.
- **Reconnect:** the UI reconnects with exponential backoff up to
  30s. Every reconnect syncs state with a `full_state` message.

## Source of truth

- **The YAML descriptor on disk is canonical.** Always. Every UI
  edit round-trips through a file write.
- **`.ts` constructor files are one-way authorship.** Mindustry
  reads them via `describe()` inside a sandboxed worker. It does
  not write `.ts` files in this build. If a user wants to author
  in visual mode, they work against the YAML; if they prefer code,
  they work in `.ts` and the UI renders it read-only.
- **No code generation from the UI to `.ts`.** No codegen to
  JavaScript either. Codegen from YAML → `.ts` is deferred to a
  later build (a separate `foundry compile` command).
- **No "visual-first" state.** The descriptor is authoritative.
  When code and visual diverge, code wins on next load.

## Dependencies

**`mindustry-server`:**

- `foundry-core` (workspace)
- `@foundry/mindustry-protocol` (workspace)
- `ws` — WebSocket server
- `chokidar` v4 — filesystem watcher
- `eemeli/yaml` v2 — YAML document round-trip
- `ts-morph` — optional, guarded; used only if `extract to YAML`
  is invoked against a `.ts` source file
- `zod` — schema validation

**`mindustry-ui`:**

- `react`, `react-dom` (v19)
- `@xyflow/react` v12
- `yjs` + `y-websocket`-free variant (plain WS adapter lives in
  `mindustry-protocol`; do not pull `y-websocket`'s server)
- `codemirror` v6 (core only; no language packs beyond yaml/typescript)
- `@foundry/mindustry-protocol` (workspace)
- `zod`

No auto-layout dependency (`dagre`, `elkjs`, `@xyflow/layout`) ships
in this build; explicit coordinates plus grid snap is the layout
story. Adding auto-layout is a deferred decision and will require
its own changeset justification.

**`mindustry-protocol`:**

- `zod`

That is the full list. Adding anything requires a written
justification in the changeset PR. One-dependency grab-bags
(lodash, radash, es-toolkit, date-fns, etc.) remain forbidden.

## File layout

Matches the alpha skeleton. Every package:

- `src/` — source TypeScript.
- `src/__tests__/` or colocated `*.test.ts` — unit tests.
- `src/index.ts` — public entry. For `mindustry-ui`, additionally
  `src/main.tsx` as the browser entry.
- `README.md` — one-sentence purpose, install, three working
  examples, a screenshot of a representative screen.
- `package.json` with `exports` for ESM consumers.
- `tsconfig.json` extending `@foundry/config/tsconfig.base.json`.
- `vitest.config.ts`.

Additional files for `mindustry-ui`:

- `index.html` — Vite entry.
- `vite.config.ts`.
- `public/` — static assets (icons, fonts).
- `__screenshots__/` — Playwright visual regression goldens
  checked into git.
- `e2e/` — Playwright end-to-end tests.

## Testing

- **Vitest for unit tests.** Same runner as alpha. Coverage
  thresholds: 70% for `mindustry-server`, 70% for `mindustry-ui`
  non-canvas logic, 80% for `mindustry-protocol`. The canvas
  rendering layer is exempt from unit coverage and covered by
  visual regression instead.
- **Playwright for end-to-end and visual tests.** Pinned to a
  Chromium version; goldens are per-OS.
- **Deterministic rendering mode** for visual tests: `?deterministic=1`
  disables all animations, seeds random ids, pins viewport to
  1440×900, forces dark mode.
- **Axe for accessibility.** `@axe-core/playwright` runs against
  every visual snapshot target. Zero violations at `critical` or
  `serious` severity are tolerated; the suite fails on any such
  violation. Lesser violations are listed in the report.
- **Lost Pixel for PR-level visual diff review.** Self-hosted. No
  SaaS dependency, no paid plan.
- **Live-engine integration tests** use `harness-mock` exclusively.
  Running against `harness-claude-code` is out of scope here; the
  alpha already covers that contract and mindustry does not
  introduce new harness behavior.
- **No snapshot tests for logic.** The alpha rule holds. Visual
  snapshots are the only snapshot form used, and each one has a
  single visual contract (the screenshot is the contract).

## Visual regression

- **Every state in the design spec has a snapshot target.** Seven
  node states, each edge style, empty canvas, single nodes of each
  kind, a 10-node live run, a 50-node graph, a 200-node perf graph
  at fit-to-viewport.
- **Goldens are per-OS** (darwin-arm64, linux-x64). CI runs on
  linux-x64; local runs on darwin-arm64 regenerate and diff
  against the linux set via a containerized runner.
- **Goldens live under `packages/mindustry-ui/__screenshots__/`**
  and are reviewed in PRs. They are not generated on the fly in CI.
- **Trailhead's `add-visual-linting` skill is the baseline.**
  Extend it with a `lost-pixel.config.ts`; do not add a parallel
  skill.
- **Trailhead's `add-browser-mcp` skill registers the Playwright
  MCP** in the project `.mcp.json`. Used during development for
  Claude-driven exploratory review. Not part of the automated
  check pipeline.

## Performance

- **First paint in <1s** on an M2-class machine running the dev
  server locally. Measured by Playwright.
- **First paint bundle <500KB gzipped.** Measured by
  `vite build --report`.
- **30fps sustained pan/zoom on a 200-node graph.** Measured by
  the perf test in `scripts/perf-canvas.ts`.
- **Engine overhead:** live-mode rendering adds <2ms per event to
  the alpha step-boundary measurement. Events that arrive faster
  than 60Hz batch into the next animation frame.
- **No synchronous filesystem I/O in the server.** `node:fs/promises`
  only. Same as alpha.

## Accessibility

- **Keyboard-navigable.** Every interactive element has a focus
  ring (dashed alert-orange, see `design.md`) and tab order is
  left-to-right, top-to-bottom by HUD region.
- **Screen-reader hooks on the canvas.** The canvas has an ARIA
  live region that summarizes the current run: node states,
  latest event. Not a replacement for the visual surface; an
  auxiliary channel.
- **Color is never the only signal.** Status dot color agrees with
  dot position (center-offset varies by state) and with a
  monospace abbreviation ("RUN", "OK", "FAIL") on hover.
- **Motion respects `prefers-reduced-motion`.** Pulsing, token
  flow, and camera springs all clamp to instant transitions; the
  canvas still animates state changes, but without breathing or
  sliding.
- **Contrast ratios:** body text ≥4.5:1 against its background;
  display text ≥3:1. Status dots are not text and are exempt; the
  dot+position pair carries the signal.

## Packaging and distribution

- **Published as `@foundry/mindustry-server`, `@foundry/mindustry-ui`,
  `@foundry/mindustry-protocol`.** Semver. Changesets.
- **`mindustry-server` ships a CLI bin** that `foundry ui`
  delegates to. Users install with `pnpm add -g @foundry/mindustry-
  server` or invoke via `pnpm dlx`.
- **`mindustry-ui` ships as a static bundle** inside
  `mindustry-server`'s published tarball. The UI package is
  publishable independently for harness authors who want to embed
  it in their own sidecar, but the default install is one command.
- **No Electron, Tauri, Wails distribution.** No native installers.
  A browser tab is the shipping form.
- **MIT license across all packages.** Same as alpha.

## Writing style (docs, commits, comments)

Same as alpha. Imperative commit subjects. Prose over bullet-vomit.
No LLM tells. Comments explain why. Em-dashes sparingly.

## Check command

All of the following must exit 0:

```bash
pnpm install --frozen-lockfile \
  && pnpm -r typecheck \
  && pnpm -r lint \
  && pnpm -r test --run \
  && pnpm -r build \
  && pnpm --filter mindustry-ui exec playwright test \
  && pnpm --filter mindustry-ui exec lost-pixel
```

This is gated by the alpha's existing `pnpm check`; the mindustry-
specific additions extend it rather than replacing it.

## Out of scope (do not add, even if tempting)

- `.ts` source rewriting from the UI. Mindustry reads TS; only YAML
  writes.
- Multi-user collaboration. One connection, one editor.
- Authentication. Loopback-only.
- Cloud deploy, hosted version, account system, licensing.
- Remote engine support. The server hosts the engine in-process.
- Token-level streaming on the canvas. Step-boundary animation only.
- Model provider management UI. Read-only inspection.
- Graph auto-layout. Grid snap plus explicit coordinates.
- Schematic marketplace. Share strings only.
- Electron / Tauri / Wails. Browser tab served by local CLI.
- Python or non-TS step scripting. Alpha rule.
- Workflow registry or cross-process workflow loading.
- Persistent run history beyond `.foundry/run/<run_id>/`.
- Telemetry of any kind.
- Third-party icon libraries, CSS frameworks, component libraries.
