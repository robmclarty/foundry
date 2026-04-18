# tools/visual

Opt-in visual and accessibility linting presets. The files under `presets/` are starting configs for Playwright, Stylelint, axe-core, and `@projectwallace/css-analyzer`, sized to be copied wholesale into a target app.

## How this fits the repo

Nothing in `tools/visual/` runs during `pnpm check`. The preset files are static templates. The `add-visual-linting` skill is what activates them — it copies files into a target app under `apps/*` and installs the concrete devDependencies *there*, not at the workspace root. That keeps the fast-mode check under 10 seconds even when visual linting is in active use elsewhere in the repo.

## When you want it

Run the skill:

```text
.claude/skills/add-visual-linting/SKILL.md
```

It prompts for a target app, copies the presets, wires a `check:visual` script into the app's `package.json`, and installs the devDeps. You can then run `pnpm --filter <app> run check:visual` to get the full visual-linting stack.

For browser-driving via MCP (e.g. so Claude can inspect a running app), use the sibling skill:

```text
.claude/skills/add-browser-mcp/SKILL.md
```

It offers Playwright MCP (default, local) or Vercel `agent-browser` (remote).

## When you don't

Delete the directory:

```bash
rm -rf tools/visual
```

The `pnpm-workspace.yaml` matches on `tools/*`, so removing the directory removes the workspace entry. Nothing else in the repo depends on `@tools/visual`.

## Preset contents

| File                                  | Purpose                                               |
|---------------------------------------|-------------------------------------------------------|
| `presets/playwright.config.ts`        | Baseline Playwright config (line + JSON reporter)     |
| `presets/stylelint.config.mjs`        | `stylelint-config-standard` with practical overrides  |
| `presets/axe.setup.ts`                | Playwright fixture exposing an `AxeBuilder` factory   |
| `presets/css-analyzer.config.mjs`     | Soft thresholds for a shipping stylesheet audit       |

Tune the copies in the target app. Don't edit the source presets unless you're changing the starter for all future apps — treat this directory like `templates/`.
