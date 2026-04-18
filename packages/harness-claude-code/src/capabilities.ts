// Capability declaration and CLI-flag forwarding.
//
// The harness advertises a fixed capability set; an agent's `capabilities`
// payload is translated into the `claude` CLI flags the subprocess expects.
// Keeping this isolated from the spawn layer makes the flag shape unit-
// testable without mocking a subprocess.

import type { AgentExecutionConfig, Capability, CapabilityRequest, Tool } from 'foundry-core'

/**
 * Capability set the Claude Code harness declares. Pinned by a type-level
 * assertion to foundry-core's `Capability`, so a typo fails compilation.
 *
 * @example
 * if (CLAUDE_CODE_CAPABILITIES.has('skills')) {
 *   // build --skill flags
 * }
 */
export const CLAUDE_CODE_CAPABILITIES: ReadonlySet<Capability> = new Set<Capability>([
  'tools',
  'streaming',
  'system_prompt',
  'skills',
  'subagents',
  'mcp',
  'named_tools',
])

/**
 * Built-in tool names the Claude Code CLI exposes directly. An agent that
 * declares a tool with one of these names has the CLI handle it without a
 * foundry-side implementation — the name forwards through as
 * `--allowed-tool <name>` and the CLI reports the result back on the
 * event stream.
 *
 * @example
 * if (CLAUDE_CODE_BUILTIN_TOOLS.has(tool.name)) {
 *   // skip foundry dispatch; CLI handles it
 * }
 */
export const CLAUDE_CODE_BUILTIN_TOOLS: ReadonlySet<string> = new Set<string>([
  'bash',
  'text_editor',
  'computer_use',
])

/**
 * Shape of the CLI invocation the subprocess layer consumes. `argv` holds
 * every positional or flag argument (without the binary name); `uses_stream_input`
 * flags whether the process will receive stream-json messages on stdin
 * (tool-enabled turns) or a single raw-prompt write followed by stdin close
 * (plain one-turn completions).
 *
 * @example
 * const { argv, uses_stream_input } = build_claude_invocation(exec_config)
 */
type ClaudeInvocation = {
  readonly argv: readonly string[]
  readonly uses_stream_input: boolean
}

const CAPABILITY_FLAGS: ReadonlyArray<{
  readonly key: keyof CapabilityRequest
  readonly flag: string
}> = [
  { key: 'skills', flag: '--skill' },
  { key: 'subagents', flag: '--subagent' },
  { key: 'mcp', flag: '--mcp-config' },
  { key: 'named_tools', flag: '--allowed-tool' },
]

const push_capability_flags = (argv: string[], caps: CapabilityRequest | undefined): void => {
  if (!caps) return
  for (const { key, flag } of CAPABILITY_FLAGS) {
    for (const value of caps[key] ?? []) argv.push(flag, value)
  }
}

// Stream-json input is required only when foundry has to post
// `tool_result` messages back to the CLI. Built-in named tools are
// handled entirely by the CLI, so they do not flip this mode on.
const push_foundry_tool_flags = (argv: string[], tools: readonly Tool[]): void => {
  argv.push('--input-format', 'stream-json')
  // Mirror foundry-defined tool names to --allowed-tool so the CLI's
  // allow-list matches what the harness is prepared to dispatch.
  for (const tool of tools) argv.push('--allowed-tool', tool.name)
}

/**
 * Translate an {@link AgentExecutionConfig} into a Claude Code CLI
 * invocation. Capability payloads become flags; `model` becomes `--model`;
 * the system prompt is forwarded via `--append-system-prompt`. When tools
 * (either foundry-defined or built-in named tools) are declared, the
 * invocation opts into stream-json input so the harness can post
 * `tool_result` messages back on stdin.
 *
 * @example
 * const inv = build_claude_invocation({
 *   agent_id: 'summarize',
 *   model: 'claude-haiku-4-5-20251001',
 *   system: 'Summarize succinctly.',
 *   input: 'hello',
 * })
 * expect(inv.argv).toContain('--print')
 * expect(inv.argv).toContain('--model')
 */
export const build_claude_invocation = (exec: AgentExecutionConfig): ClaudeInvocation => {
  // `--verbose` is mandatory whenever `--print` is paired with
  // `--output-format stream-json` — the CLI refuses to emit streaming
  // events otherwise ("requires --verbose").
  const argv: string[] = ['--print', '--output-format', 'stream-json', '--verbose']
  argv.push('--model', exec.model)
  argv.push('--append-system-prompt', exec.system)
  push_capability_flags(argv, exec.capabilities)

  const tools = exec.tools
  const uses_stream_input = (tools?.length ?? 0) > 0
  if (uses_stream_input && tools) push_foundry_tool_flags(argv, tools)

  return { argv, uses_stream_input }
}

/**
 * Compute the subset of capabilities an agent exercised. Used at runtime to
 * emit a precise `harness_unavailable` message if the declared set is
 * missing one; the first missing capability wins.
 *
 * @example
 * const missing = first_missing_capability(exec, CLAUDE_CODE_CAPABILITIES)
 * if (missing) return err(harness_unavailable({ ..., reason: missing }))
 */
export const first_missing_capability = (
  exec: AgentExecutionConfig,
  supported: ReadonlySet<Capability>
): Capability | undefined => {
  const needed: Capability[] = []
  if ((exec.tools?.length ?? 0) > 0) needed.push('tools')
  if ((exec.capabilities?.skills?.length ?? 0) > 0) needed.push('skills')
  if ((exec.capabilities?.subagents?.length ?? 0) > 0) needed.push('subagents')
  if ((exec.capabilities?.mcp?.length ?? 0) > 0) needed.push('mcp')
  if ((exec.capabilities?.named_tools?.length ?? 0) > 0) needed.push('named_tools')
  for (const cap of needed) {
    if (!supported.has(cap)) return cap
  }
  return undefined
}
