# Foundry — Alpha Design

*Alpha ships a framework, a CLI-adjacent library, and no graphical UI. The
visual identity that shapes mindustry (the authoring and monitoring surface)
is declared here so downstream builds share one aesthetic, but the only
visual surface the builder must ship in alpha is CLI output and generated
documentation. The design tokens below are the hard values that govern
everything visible to a human in alpha (terminal colors, README layout,
example output), and the directional guidance governs what comes next.*

## Design principles

The north star is **opinionated, alive, mechanical, legible at high density**.
Nothing about foundry should feel generic. Every pixel, every log line, every
code sample carries identity.

- **Density is OK. Hostility is not.** A mindustry cockpit is dense; it is
  legible because every element has clear identity. In alpha that means
  terminal output that packs information without becoming a wall of text:
  clear section headers, consistent spacing, colored status sigils.
- **Mechanical, not smooth.** Animations (later) feel like physical things
  moving. In alpha's terminal: discrete state transitions, no spinners that
  mask what is happening.
- **Factory metaphor is the organizing image.** The resource being refined
  is intent; the product is working software. This influences how run
  states are named (`idle`, `ready`, `running`, `producing`, `waiting`,
  `failed`, `succeeded`) and how examples are framed.
- **Type carries weight.** Typography is a first-class element, not a
  neutral content container. Even in a terminal, ASCII box-drawing and
  deliberate capitalization carry voice.

## Color tokens (hard values)

Color is non-decorative. It signals state. These are the tokens every
alpha surface (CLI output, README badges, generated markdown) respects.
Mindustry will use the same palette in its canvas.

| Role | Hex | Terminal (ANSI) | Used for |
|------|-----|-----------------|----------|
| Alert orange | `#ff6b1a` | `38;2;255;107;26` | Active / running steps |
| Acid yellow | `#ffd60a` | `38;2;255;214;10` | Warnings, attention |
| Deep teal | `#0b6e7f` | `38;2;11;110;127` | Idle / ready nodes |
| Factory grey (dark) | `#2a2a2a` | `48;2;42;42;42` | Default dark background |
| Factory grey (light) | `#e8e6e0` | `48;2;232;230;224` | Light-mode paper |
| Hot red | `#e63946` | `38;2;230;57;70` | Failures, aborts |
| Cool green | `#2ecc71` | `38;2;46;204;113` | Success verdicts |
| Magenta accent | `#ff006e` | `38;2;255;0;110` | Sparing highlight only |

Dark mode is the default everywhere. Light mode exists (paper), but the
hue relationships are the same; light mode is not a color inversion.

**Gradients are forbidden inside UI chrome.** Flat fills with sharp
borders. Gradients are reserved for data visualization (e.g., a heatmap
of step runtime, in a later build). Terminal output uses solid ANSI
colors; no 24-bit gradient sequences.

## Typography (hard values for documents and code samples)

Three faces total across everything foundry produces. No more.

- **Display face:** a geometric or industrial sans with strong
  personality. Directional options: Druk Wide, Monument Grotesk, Neue
  Haas Grotesk Display, Space Grotesk (lighter), Archivo Black (chunky).
  Used for section headers in generated documentation at 32px+ and for
  node labels in mindustry.
- **Body face:** IBM Plex Sans. Used at 14–16px for README body copy
  and prose documentation. Chosen for slight personality plus readable
  rendering at small sizes.
- **Monospace:** IBM Plex Mono. Used for step ids, log output, code,
  schema names, everywhere identity matters more than reading speed.
  This is the face every terminal and every code block uses.

**Typographic discipline.** Weight and size do the work; only three
faces ever. Node labels in mindustry (future) use the display face
because each node deserves strong visual presence. In alpha's generated
README and docs: headings in display, body in Plex Sans, code in Plex
Mono.

## CLI output style (hard constraints)

Alpha's only live-running visual surface. The CLI from `examples/` and
from any future `foundry` binary respects these rules.

- **Status sigils are one glyph plus a color.** `●` alert orange for
  running, `○` deep teal for idle, `✓` cool green for success, `✗` hot
  red for failure, `▲` acid yellow for warning. No emoji unless the
  user explicitly enables them.
- **Section headers use display-face capitalization.** All-caps, spaced
  letters: `R U N N I N G   S T E P`. Used sparingly, only at phase
  boundaries.
- **Boxes are ASCII, not Unicode box-drawing.** Portable; renders
  identically across terminals.
- **No spinners that mask progress.** A long-running step prints events
  as they happen: `[12:04:03] step_start id=plan` on its own line.
  Silent intervals are the signal that something is wrong, not the
  signal that the tool is polite.
- **Errors name the problem.** "The `ollama-local` harness is not
  registered. Add it to your context, or use `--harness claude-code`." Not
  "Something went wrong."
- **Empty states speak plainly.** "No workflows yet. Try `foundry init`."
  Not "Welcome! Let's get you started on your journey."

## README and docs layout (hard constraints)

Every package README follows the same skeleton so a reader orients
instantly.

```
# <package-name>

<one sentence: what this package does>

## Install

<one command>

## Quick start

<working code block that is extracted and run in the test suite>

## Examples

1. <one-line description> — <command or link>
2. <one-line description> — <command or link>
3. <one-line description> — <command or link>

## API

<link to generated reference, or inline if small>

## Status

<version, stability note>
```

Markdown discipline: `#` for the package name only, `##` for
top-level sections, `###` for sub-sections, never deeper. Fenced code
blocks tagged with language (`ts`, `sh`, `yaml`, `json`). No "coming
soon" stubs; either the section is complete or the section does not
exist.

## Mindustry directional guidance (for later builds)

Alpha does not ship the UI, but the design tokens above plus these
directional notes keep the shape consistent when mindustry arrives.

- **Factory graph is the centerpiece.** Nodes by kind (agent nodes,
  script nodes, composite nodes) have distinct silhouettes, so kind is
  recognizable at a glance before the label is read.
- **Labels live inside nodes, not on hover.** Identity matters more than
  pixel density.
- **Edges are directional and typed.** Edge color or pattern reflects
  payload shape. Compatibility errors show as red pulsing edges.
- **Running nodes pulse on a 2-second breathing rhythm.** Not a fast
  throb. Producing nodes show a direction-of-flow indicator along their
  outgoing edge.
- **Selection is a fact, not a hint.** 3px highlight in alert orange.
  No drop shadows.
- **Grid snap on by default.** A factory should feel laid out on
  purpose, not free-floating.
- **Chunky borders.** 2–3px where borders appear. No hairlines.
- **Buttons look pressable.** Minimum 44px height for primary actions.
  Strong fills, tonally matched borders, 1–2px vertical offset on hover,
  full 3px depression on active.
- **Disabled is hatched, not greyed.** Opacity-50 is not a disabled
  state; a stippled or hatched fill is.

## What to avoid everywhere

- Neumorphism. No soft pressed-in gradient buttons.
- Glassmorphism. No frosted translucency.
- Bento-grid dashboards. No 3×3 of uniform rounded cards.
- Thin-weight sans-serif as the default body face.
- Muted slate gradients.
- Shadcn out of the box (the primitives are fine if every visible pixel
  is restyled; the default look is not).
- Emoji as primary iconography (custom icons in the future, from a
  cohesive set).
- Skeleton loading states; honest mechanical indicators instead.
- Marketing voice in user-visible copy.

## Voice and copy

- Direct, informed, occasionally funny. Never cutesy.
- Labels are nouns. Buttons are verbs. Help text is optional.
- Error messages name the problem and a next step. No "an error
  occurred."
- Documentation is written by someone who has done the work, not a
  marketing proxy. Technical, opinionated, concrete.

## The only acceptable outcome

A contributor opens the repo and, from the README alone, sees that
this is not a generic framework. They see the factory metaphor, the
color palette, the precise typography, the refusal to pad prose.
Their reaction is **"holy shit, this is opinionated."** That is the
target. "Nice but feels generic" fails. "Striking but I don't know
how to use it" fails. Both have to land: opinionated and
unambiguously usable.
