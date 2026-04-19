# Mindustry — Build Design

*Visual and interaction identity for the mindustry build. The alpha's
`design.md` set the palette, typography, and directional notes for the
UI when it arrived; this document takes that directional guidance and
makes it concrete, measurable, and testable. Every token here is
either a hard value (hex, px, ms) or a rendered fixture checked into
the screenshot suite.*

## North star

A developer opens `foundry ui` and sees a factory. Not a dashboard.
Not an npm package's marketing page. A working cockpit where the
machinery of their intent is laid out in chunky, industrial, alive
geometry. The response is **"holy shit, this is mine to drive."**

The reference, directly and unapologetically, is the game Mindustry.
Chunky pixel-art factories. Resource flow you can see. Nodes with
distinct silhouettes. Status signals that do not require
interpretation. We steal the aesthetic because the aesthetic teaches
the substrate: a workflow *is* a factory, and a factory is what a
developer is used to inspecting, optimizing, and debugging.

## Design principles

- **Opinionated, alive, mechanical, legible at high density.** The
  alpha's north star holds. Mindustry is the first surface where
  "alive" becomes visible motion — pulsing cores, tokens in transit,
  particles on output edges. Every pixel carries identity.
- **Density earns its keep.** 20 node states on screen at 1440×900
  without scrolling. Clarity comes from silhouette and color
  discipline, not from whitespace.
- **Mechanical, not smooth.** State transitions snap. Nothing fades.
  A node goes idle → running as a single chunk, not an ease-out.
  Particles and flows are the only continuous animation; everything
  else is discrete.
- **Factory metaphor holds at every scale.** A nested composite
  looks like a larger version of any leaf at its level. Zoom in,
  see smaller factories. The recursion from `vision.md` is visible.

## Color tokens

Hard values. Every surface obeys these. Light mode exists as a
secondary; hue relationships are identical.

| Role | Hex | Used for |
|------|-----|----------|
| Chassis light | `#B0BAC0` | Node body highlight face |
| Chassis mid | `#989AA4` | Node body mid tone |
| Chassis dark | `#6E7080` | Node body shadow face |
| Chassis bottom | `#4A4B53` | Node body drop edge |
| Decal warm light | `#FEB380` | Role accent highlight on running/active nodes |
| Decal warm mid | `#EA8878` | Role accent mid |
| Decal warm dark | `#BC5452` | Role accent shadow |
| Alert orange | `#FF6B1A` | Selection, primary actions, running sigil |
| Acid yellow | `#FFD60A` | Warnings, partial, attention |
| Deep teal | `#0B6E7F` | Idle / ready nodes, data-flow mode overlay |
| Hot red | `#E63946` | Failures, aborts, STOP |
| Cool green | `#2ECC71` | Success verdicts, healthy status dot |
| Magenta accent | `#FF006E` | Rare highlight; overlay mode indicators |
| Panel grey | `#2A2A2A` | Default dark background |
| Panel paper | `#E8E6E0` | Light-mode paper |
| Hole black | `#2C2D38` | Interior recesses on sprites (drill bits, barrels) |

**Role palette for edges and overlay modes** (sourced from the in-
game logic-canvas block, which picks up where the chassis set ends):

| Hex | Used for |
|-----|----------|
| `#362944` | Overlay dim — unselected nodes when a subgraph is highlighted |
| `#C45D9F` | Magenta — composite boundary edges |
| `#E39AAC` | Pink — rare highlight on schematic-in-library state |
| `#F0DAB1` | Cream — inspector panel paper tone |
| `#6461C2` | Indigo — stream edges |
| `#2BA9B4` | Teal — array edges |
| `#93D4B5` | Mint — scalar edges |
| `#F0F6E8` | Bone — minimap background |

**Gradients are forbidden inside UI chrome.** Flat fills with sharp
borders. Gradients are reserved for the budget meter and for a
future heatmap overlay.

## Typography

Three faces. No more.

- **Display face:** Space Grotesk Bold at 32px+. Used for section
  headers in the HUD, node labels in the factory graph, and the big
  "STOP" button. Generous tracking (+20 at display sizes).
- **Body face:** IBM Plex Sans at 14–16px. Inspector copy, log
  entries, modal bodies.
- **Monospace:** IBM Plex Mono at 13px. Step ids, event log, code,
  schema names, hex values, descriptor paths.

Weight and size do the work. No italic (except in the monospace
inline code font). No light weights; body is Regular (400),
emphasis is Medium (500), display is Bold (700).

## Node silhouette vocabulary

Silhouettes are how kind is read before color. Each node is a React
Flow custom node component — a React component returning an SVG
chassis inside a positioned `<div>` with `<Handle>` elements for
sockets. The SVG paths are authored per kind, not generated. Every
node component renders at a default size of **128×80px**; the SVG
viewBox is `0 0 128 80` so the geometry scales crisply at any React
Flow zoom level. The canonical kinds:

- **`ScriptNode`** — square chassis SVG path with a bevel cut in the
  upper-left corner; a four-tooth gear `<g>` inside a central
  chamber, rotated via `transform: rotate(…)` during `running`.
  Bottom-edge lip. Handles: one input `<Handle position="left">`,
  one output `<Handle position="right">`.
- **`AgentNode`** — hexagonal chassis SVG path. Center iris sigil
  (stacked trio of half-moons, SVG `<path>`). Harness type signaled
  by a 3px decal `<rect>` across the top edge: teal (`#0B6E7F`) for
  claude-code, slate (`#6E7080`) for mock, future colors reserved.
  Handles: one input, one output, plus 0-N tool-port handles along
  the bottom edge.
- **`CompositeNode`** — rounded-square chassis SVG with a visible
  interior showing a 3×3 `<g>` grid hint. Border stroke is 3px
  (leaves are 2px); composites read as "contains something."
  Handles: one input, one output. Double-click calls `setNodes()`
  with the descendant descriptor's interior.
- **`tool`** — not a standalone React Flow node; renders as a
  small circular `<circle>` decoration attached to an `AgentNode`'s
  bottom edge, one per tool, inside the agent's own SVG.
- **`CheckpointNode`** — anvil silhouette SVG with a git-commit-hash
  sigil in mono text. Used sparingly.

**Chassis shading rule.** Top-right light source, diagonal split.
Light face uses `#B0BAC0`, dark face uses `#6E7080`. Every SVG path
obeys this via a two-color fill (split via a `<clipPath>` or by
authoring the silhouette as two stacked `<path>` elements) so the
canvas reads as a consistent world. The rule is a test: a screenshot
of any node at rest, color-picked at the upper-right and lower-left
pixels of its chassis, should return the two tokens above.

**Status dot.** Every node carries a 6px dot in its upper-right
corner that encodes current state:

| Dot color | State |
|-----------|-------|
| `#0B6E7F` (deep teal) | idle |
| `#2ECC71` (cool green) | ready, succeeded |
| `#FF6B1A` (alert orange) | running |
| `#FFD60A` (acid yellow) | waiting, producing-but-throttled |
| `#E63946` (hot red) | failed, aborted |
| `#989AA4` (chassis mid) | skipped, not-yet-reached |

The dot is the single most important element after the silhouette.
It is always legible at any zoom where the sprite is visible.

## Edge styles

- **Scalar** — mint solid line (`#93D4B5`), 2px, single arrowhead at
  target.
- **Array** — teal (`#2BA9B4`) dashed line (8px dash, 4px gap), 2px,
  single arrowhead.
- **Stream / async iterable** — indigo (`#6461C2`) double line, 2px
  each stroke, 3px gap, single arrowhead.
- **Schema mismatch** — hot red (`#E63946`) solid, pulsing at 2Hz
  while the incompatibility persists. Hovering surfaces a typed
  error message inline.
- **Composite boundary** — magenta (`#C45D9F`) solid, signals a
  descriptor fragment that crosses a composite boundary. Rare.

**Tokens-in-flight.** When the source node is in `producing` state,
the custom edge component renders 3-5 small square `<rect>` tokens
(6×6px) inside a `<g>` whose position is driven by SVG
`<animateMotion>` following the same path React Flow returns from
`getBezierPath()`. Tokens move at 60px/s; a new one spawns every
500ms while `producing`. Token fill matches the edge's base color.
This is the feature that makes a live workflow look alive and it is
the one place SVG animation is load-bearing in the UI — everything
else is discrete.

## Chrome and borders

- **Node border:** 2px solid `#4A4B53` for leaves, 3px for composites.
- **Panel border:** 2px solid `#2A2A2A` on dark mode; 2px solid
  `#4A4B53` on light mode.
- **Inspector panel:** `#F0DAB1` cream paper tone on light mode,
  `#2A2A2A` on dark mode. 1px inner border. Sharp corners (0px
  border-radius everywhere).
- **Selection:** 3px `#FF6B1A` alert-orange outer outline, 2px
  offset from the chassis edge. Driven by React Flow's built-in
  `[data-selected]` attribute via a CSS sibling selector. No drop
  shadow. No glow.
- **Focus (keyboard):** same as selection but dashed at 8px/4px.
- **Hover:** sprite lifts 2px via transform; no shadow. Cursor
  becomes a custom "wrench" svg on interactive zones.

## Layout and density — the HUD

L-shaped HUD, direct translation of the game's. All elements fixed
to the viewport; the canvas is infinite behind them.

```
┌─────────────────────────────────────────────────────────────────┐
│ [budget meter]          [run state]                 [minimap]   │
│                                                                 │
│                                                                 │
│                    ( factory canvas )                           │
│                                                                 │
│                                                                 │
│                                                                 │
│ [run │ stop │ step]                  [palette ─── inspector]    │
└─────────────────────────────────────────────────────────────────┘
```

- **Budget meter** — top-left. A horizontal bar, 320px wide, 16px
  tall. Fill interpolates teal → orange → red as burn approaches
  the configured limit. Numerical readout in mono beside it: `$1.23
  / $5.00`. Always visible during a run; dims when idle.
- **Run state badge** — top-center. Reads `IDLE`, `RUNNING`,
  `FAILED`, `SUCCEEDED` in display face with spaced capitals. Color
  matches the state.
- **Minimap** — top-right. 240×160, `#F0F6E8` background, shows the
  whole factory graph as colored blocks, a viewport rectangle
  overlay, and dots for currently-running nodes. Click to jump.
- **Run controls** — bottom-left. Three pressable buttons, 44px
  tall: `RUN` (filled teal), `STOP` (filled red, always visible
  during a run), `STEP`. Display face labels, no icons.
- **Palette / inspector** — bottom-right. Docked panel, 480px wide.
  Tabbed: `PALETTE`, `INSPECTOR`, `LOG`. Resizable, collapsible.
  Default open.

Grid inside the canvas is visible at 12% opacity in the chassis
mid tone. Nodes snap to 16px grid cells. Padding inside a node
(between chassis edge and interior content) is 8px; gutter between
nodes at rest is 24px.

## Motion

Mechanical, not smooth. Timings are exact.

- **State transitions** — 0ms, discrete. A node going idle → running
  swaps the dot color in one frame. No fade. Watching a status
  change should feel like a switch being thrown.
- **Pulse on running nodes** — 2000ms breathing cycle. Brightness
  modulates ±10% on the chassis highlight face via a CSS
  `@keyframes` that runs only when the node's data carries
  `status === 'running'`. The wave is a smoothed triangle (not
  sine — a hint of mechanical).
- **Tokens on edges** — 60px/s linear motion via SVG
  `<animateMotion>` along React Flow's computed bezier path. One
  new token enters every 500ms while the source node is producing.
  Tokens fade out at the target node over 120ms.
- **Hover lift** — 120ms ease-out, 2px vertical offset.
- **Drag ghost** — follows the cursor 1:1 with 20% opacity; snaps
  to grid on release with a 60ms settle.
- **Panel open/close** — 180ms cubic-out, transform only.
- **View transitions (e.g. zoom-to-composite)** — 240ms ease-in-out,
  camera springs.

**Forbidden motion:** skeleton loaders, shimmer fills, pulse on
idle, gradient washes, any motion that lasts longer than 250ms
outside of node pulsing. A UI with an active long-running animation
is hiding information.

## Sound (optional, off by default)

Following the alpha's voice, and the game's Factorio-adjacent sound
design:

- `run_start` — soft mechanical click, ~120ms.
- `step_end (succeeded)` — dull thud, low.
- `step_end (failed)` — single short beep.
- `workflow_complete` — small bell, one note.

Disabled by default. Enabled via a toggle in the inspector. Never
more than one sound per event; no audio layering.

## Factory graph specifics

- **Node labels live inside the sprite, not on hover.** Display
  face, 12px, white or `#2A2A2A` depending on chassis tone. Always
  visible above 0.5x zoom; disappear below.
- **Edges are directional, visible, typed.** The edge vocabulary
  above. No invisible-until-hover edges.
- **Running state is obvious.** Breathing pulse + tokens flowing +
  status dot change. Three independent signals agree. A user
  glancing at the canvas should know which nodes are live without
  squinting.
- **Zoom-out preserves kind.** At <0.5x, labels hide, silhouette
  simplifies to a solid colored block keyed to kind, status dot
  remains visible. The factory's shape is still readable at full
  zoom-out.
- **Selection is a fact, not a hint.** 3px alert-orange highlight.
  No drop shadow. No glow. Multi-select rectangle is alert-orange
  dashed, 2px.

## Overlay modes

Borrowed from the game's power-grid toggle. Implemented as a top-
level CSS class on the React Flow root (`[data-overlay="data-flow"]`
etc.) plus conditional rendering in the custom edge/node components;
no separate render path.

- **Data-flow mode** — press `v`. Every node dims to `#362944` except
  those on the currently-selected path; edges on the path thicken
  to 3px and render token flow even at rest.
- **Schema mode** — press `s`. Edges show their payload shape name
  as an inline SVG `<text>` label at their midpoint; incompatible
  edges pulse red.
- **Budget mode** — press `b`. Every node shows a stacked bar (SVG
  `<rect>` overlay inside its chassis) of its share of the current
  run's cost, scaled to the visible canvas area.

Modes are mutually exclusive. Escape exits.

## Status signals

Aggressive. Ambiguity is the enemy.

- **Seven node states, seven dot colors** (above).
- **Budget state** always visible top-left.
- **Abort** always visible bottom-left, hot red, 56px tall when a
  run is active (larger than other buttons; always reachable).
- **Disconnected from engine** surfaces a full-width hot-red banner
  at the top of the viewport with "ENGINE OFFLINE" in display face
  and a reconnect spinner (the only spinner allowed in the UI).

## Copy

Direct, informed, occasionally funny. Never cutesy. Labels are
nouns, buttons are verbs, tooltips only for non-obvious affordances.

- **Empty state (no workflow loaded):** `No workflow loaded. Drop a
  .yaml file here, or run \`foundry ui path/to/workflow.yaml\`.`
- **Engine error (harness missing):** `The \`ollama-local\` harness is
  not registered. Add it to your context, or change this agent's
  harness to \`claude-code\`.`
- **Schema mismatch on edge:** `This edge's source returns a
  string[]; the target expects a string. Wrap the target in
  \`map(body)\` or change the output schema.`
- **Saved:** `Saved.` That's it. Not "Successfully saved workflow!"

## Schematic preview images

A saved schematic's exported PNG thumbnail obeys the node and
edge vocabulary above at 3x zoom, cropped to the subgraph's
bounding box plus 16px padding, on a `#F0DAB1` cream background.
The image is 256×128, PNG, embedded as base64 in the schematic
string. This is a reference for chat clients that can render image
previews; the canonical data is the YAML.

## What to avoid

(Reiterated and sharpened from alpha's design.md.)

- **Neumorphism.** Not here, not ever.
- **Glassmorphism.** No frosted panels.
- **Bento grids.** No 3×3 of uniform rounded cards.
- **Thin-weight sans as default.** Plex Sans Regular is the minimum
  weight.
- **Muted slate gradients.** Gradients are reserved for the budget
  meter and later data viz.
- **Rounded corners.** 0px border-radius anywhere in the UI chrome.
  (The hexagonal agent sprite has its geometry; that is not a
  border-radius.)
- **Shadcn out of the box.** The primitives are fine if every
  visible pixel is restyled.
- **Emoji as iconography.** Custom icons, 1–2px stroke, on a 24×24
  grid. If an icon is missing, draw it.
- **Skeleton loading states.** If something is loading, it is
  mechanically indicated (reconnect spinner) or absent.
- **Marketing voice in user-visible copy.** Not one word.

## Voice

Factorio instruction manual, not Vercel blog post. You have the
equipment, you understand it, you are not being sold anything.
Empty states name the next action. Errors name the problem. Help
text is optional. Documentation is written by someone who has done
the work.

## The only acceptable outcome

A contributor opens `foundry ui` for the first time. The factory
greets them. They see node silhouettes that tell them what each
step is before they read the label. They click RUN and watch
tokens flow between nodes with visible motion. Their face changes.
They say: **"holy shit, this is mine."**

"Nice but generic" fails. "Striking but I don't know how to use
it" fails. Both land or neither does.
