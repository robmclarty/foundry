# Mindustry — Build Taste

*Preferences that shape the code and the UI but are not hard gates.
The builder follows them unless there is a concrete reason not to,
and notes any deviation in the handoff. Alpha taste (snake_case,
plain data over classes, tagged unions, small functions) carries
over verbatim for all code. What follows is additional taste for
the browser UI, the sidecar server, and the bidirectional sync
layer — three surfaces alpha did not have.*

## UI feel

- **Opinionated before polished.** A sharp edge with a strong voice
  beats a smooth edge with none. If a review reads as "nice but I
  can't remember what it looks like," go back.
- **Mechanical, not smooth.** State transitions snap. Pulses breathe.
  Tokens slide. Nothing else moves. A canvas that is not currently
  running is a canvas that is not currently animating.
- **Density is a feature.** A cockpit shows work. If there is a
  choice between fewer things on screen and more information
  legible at a glance, the second wins. Empty space is not a
  design achievement.
- **One way to read kind at a glance: silhouette, then color, then
  label.** If a user has to read the label to know whether a node
  is an agent or a script, the silhouette vocabulary has failed
  and the design needs a fix, not a tooltip.

## Composition shape (nodes and edges)

- **A node is a React component composed from parts.** Chassis SVG,
  decal SVG, status dot `<div>`, label `<div>`, React Flow
  `<Handle>`s. Each part is independently renderable and the
  composition is data-driven from the descriptor. A new primitive
  arrives and the component assembles from the existing parts.
- **Node components are authored, not generated.** We do not ship
  a "generic node renderer" that draws whatever shape the
  descriptor asks for. Each kind has a hand-authored SVG silhouette
  wrapped in a dedicated React component registered in
  `nodeTypes`. Adding a new kind requires adding a new component;
  this is the point.
- **Use React Flow's primitives before reaching for custom
  versions.** `<Handle>` for sockets; `<MiniMap>` for minimap;
  `<Controls>` for zoom/fit; `<Background>` for the grid;
  `onConnect` / `isValidConnection` for wiring validation;
  `useReactFlow()` for programmatic viewport control. If a feature
  can be expressed by styling or composing a built-in primitive,
  we style or compose the built-in primitive. Hand-rolling a
  parallel version because it would be "more Mindustry-feeling" is
  the wrong trade.
- **Edges are typed, not styled.** Edge appearance is a function of
  the payload schema — scalar, array, stream, mismatch. Edge
  styling is never a decorative choice. When in doubt about a new
  edge style, ask whether the type system already distinguishes
  the case; if it does, use the existing style; if it doesn't,
  consider whether the type system should.
- **The inspector is a text editor, not a form.** A step's config
  edits inline in YAML with syntax highlighting and Zod-validated
  autocomplete, not as a generated form with twenty labeled inputs.
  Forms lie about what the underlying data is.

## Data flow

- **The descriptor is the state.** React's view state mirrors the
  descriptor; it does not parallel it. A render decision that
  depends on something not in the descriptor is a smell — either
  the descriptor is incomplete, or the decision is ephemeral
  (hover, drag preview) and lives in a named local hook.
- **WebSocket events are the only server push.** No polling. If
  the UI needs a piece of server state that is not in the current
  descriptor or event log, add a message type; don't add a GET.
- **Yjs is the edit buffer; do not promote it.** The Yjs doc is
  scaffolding for undo/redo and loopback-safe writes. It is never
  serialized to disk. Every time the UI saves, the descriptor is
  what gets written, not the Yjs doc.
- **Do not add a state management library.** React state for
  ephemeral; URL params for routable; the descriptor for
  canonical; the Yjs buffer for editable. Redux, Zustand, Jotai,
  Recoil, and friends are unwelcome.

## Types

- **Protocol types live in `mindustry-protocol`.** Server and UI
  both import from there. Inferred from Zod; never declared
  parallel to a schema.
- **Every message type is a tagged union member.** No optional
  fields that imply a second message. If a payload can be shaped
  two ways, it is two messages.
- **Sprite props are typed from descriptor fragments, not `any`.**
  A custom node renderer takes `StepDescriptor` or a narrowed
  sub-type; it never takes "opaque props" shaped post-hoc.
- **Zod schemas are the authority for validation.** Runtime guards
  in the UI that reach for `typeof` are a code smell.

## Error handling

- **Errors are values, surfaced in the UI, not thrown.** Alpha's
  `Result` discipline extends to the browser. An unexpected server
  event is handled by the component that receives it; it does not
  propagate to an error boundary unless it is genuinely a bug.
- **Error cards have three parts: what happened, which step,
  what to try.** Not "an error occurred."
- **The unhandled-rejection listener renders a reload-able
  overlay.** A single trap, at the top of the tree, catches what
  local handling missed. The overlay offers "copy stack," "reload,"
  and "open event log."
- **Never silently discard a message.** Unknown kinds log a
  warning with the full payload. Every message is accounted for.

## Tests

- **Visual regression is the contract for visual surfaces.** Unit
  tests assert logic; screenshots assert pixels. Do not write unit
  tests that scrape a rendered sprite's internals — if you want to
  verify "does this look right," take a screenshot.
- **End-to-end tests exercise the full path.** Server plus UI plus
  mock harness plus descriptor round-trip. A test that mocks the
  WebSocket and only tests the UI is testing the wrong thing.
- **Deterministic rendering is not optional.** Every visual test
  sets `?deterministic=1`; any test that depends on a random id
  or a wall-clock timestamp is a flake waiting to happen. Seed
  everything.
- **Arrange-act-assert visible in every test body.** Blank-line
  separation, same as alpha.
- **Tests read as prose.** `describe("canvas", () => { it("pulses
  the currently-running node", …) })`. No `test_pan_1_1`.
- **One screenshot per invariant.** A screenshot of "the canvas at
  rest" is one invariant; a screenshot of "the canvas mid-run with
  three nodes producing" is another. Don't bundle them into one
  image.

## State management

- **Ephemeral UI state lives in component-local hooks.** Hover,
  drag preview, modal open/closed.
- **Shared UI state lives in a tiny context with a named purpose.**
  `WebSocketContext`, `DescriptorContext`, `RunContext`. Not a
  grab-bag `AppContext`.
- **Server state lives in the descriptor and the event log.** Both
  are server-push; the client is a cache with invalidation events.
- **No local storage beyond preferences.** The user's collapsed-
  panels state, theme choice, keybinding customizations — those
  persist locally. Nothing else.

## Motion

- **Mechanical timings, not smooth curves.** Spring physics for
  node drag; cubic-out for panel open/close; linear for tokens on
  edges; instant for state transitions. Alpha's rule holds:
  animations feel like physical things.
- **Discrete state changes snap.** Idle → running is one frame.
  Not a fade, not a morph. A user watching the canvas should see
  the transition happen, not the transition play.
- **Pulse is the only long animation.** 2s breathing cycle on
  running nodes. Every other animation is <250ms.
- **`prefers-reduced-motion` clamps to instant.** Respecting it is
  non-negotiable; it is an accessibility constraint, not a
  preference.
- **No decorative motion.** If removing an animation would not
  remove information, remove the animation.

## API surface (between server and UI)

- **Small and stable over large and convenient.** Same as alpha.
  The wire schema has a known number of message kinds; expanding
  it requires a changeset entry.
- **Discriminated unions over option bags.** A "run control"
  message that could be start or stop or step is three messages,
  not one.
- **Optional fields are suspicious.** An optional field that is
  present on some messages of the same kind is a sign that the
  message type is too big.
- **Versioned with the package.** A protocol change is a minor
  bump; a breaking protocol change is a major bump. Server and UI
  pinned to matching majors at runtime; a mismatch surfaces a
  typed error on connect.

## Copy

- **Factorio instruction manual, not Vercel blog post.** The user
  has the equipment; they know what they are looking at. Don't
  narrate.
- **Labels are nouns. Buttons are verbs. Empty states name the
  next action.**
- **Errors name the problem and a fix.** "The `ollama-local`
  harness is not registered" is good; "Oops, something went
  wrong" is not.
- **No marketing voice.** "Simple, powerful, flexible" gets
  rewritten to the specific thing that is simple, powerful, or
  flexible. Usually it gets deleted.
- **Documentation is concrete.** A README with a screenshot and
  three working examples is better than a README with three
  paragraphs of prose.

## File round-trip discipline

- **The YAML on disk is the truth.** Every UI save round-trips
  through a file write; every render reflects the most recently
  read file. A "dirty" UI state is always a superset of a clean
  file state.
- **Preserve comments and order.** Document-mode YAML is load-
  bearing. A test that fails byte-identity after an idempotent
  edit is a real regression.
- **Structural diff beats string diff for the reload banner.**
  When telling a user "the file changed," show them which nodes
  moved, not a unified diff of whitespace.
- **Never auto-merge.** The banner's three choices are "reload,"
  "keep my edits," "diff." There is no fourth option that guesses.

## Node component taste

- **SVG for silhouette, HTML for content.** The chassis, decal, and
  interior chamber geometry are SVG paths authored per kind. Labels,
  the status dot, and handle positioning are HTML/CSS. Mixing the
  two is intentional — SVG gives us crisp scaling across React
  Flow's zoom range; HTML gives us text rendering and flex
  positioning for free.
- **128×80px default node, `0 0 128 80` SVG viewBox.** Pick one size
  and stick with it. Variable node sizes invite a graph layout
  problem we do not want.
- **Flat fills with 2-3 tone shading, top-right light source.** No
  gradients inside chrome. Every new node SVG obeys the shading
  rule from its first commit.
- **Color is meaning, not decoration.** A component's color either
  encodes state (status dot) or kind (chassis decal) or payload
  type (edge stroke) or selection (orange outline). A color that
  means nothing should not appear.
- **Icons on a 24×24 grid, 1-2px stroke, consistent drawing
  style.** If one icon is missing, draw it; don't pull a second
  icon library.
- **No sprite atlases, no PNG node assets.** SVG inline in the
  component. The file on disk is readable; the diff on a change
  is legible.

## Sidecar server taste

- **The server is boring.** It reads files, runs the engine,
  relays events. If the server is clever, we have done something
  wrong.
- **Pure-function handlers where possible.** A message in, a
  message out, no hidden state. State lives on `Context` (per
  alpha) and on one explicit module-level run registry that the
  abort handler consults.
- **Side effects travel via context.** The engine's `ctx.emit`
  is the existing path; the server's WebSocket writer subscribes
  to it. No ad-hoc logging paths.
- **The HTTP surface is tiny.** A GET for the UI bundle, a GET
  for `/healthz`, an upgrade to WebSocket. That is it.

## North star for mindustry taste

The test for every decision in this build: **does this sharpen the
feeling that a developer is looking at a machine they control?**

Not friendly. Not approachable. Not welcoming. *Concrete, alive,
responsive, unambiguously theirs.* A cockpit they learn quickly
and want to return to.

If a reviewer reads a diff and says "this makes the canvas feel
more like a dashboard," back to the drawing board. If they say
"this makes a state change easier to see without reading a label,"
that's the direction. If they say "this adds a second way to do
the same thing," delete the weaker one.

The alpha's north star — a piece that is legible as part of a
coherent whole — holds for every line of code. This document adds
one more: a piece that earns its pixels.
