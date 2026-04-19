// Deterministic mock responses, keyed by the prompt-tag prefix prompts.ts
// emits. In mock mode the benchmark becomes a smoke test: every config
// returns a working fix for every fixture, which exercises the full
// orchestration (agent steps, ensemble fan-out, refine_loop convergence)
// without hitting the network. Real quality measurement requires
// `FOUNDRY_HARNESS=claude-code`.

import type { MockResponse } from 'harness-mock'
import type { FixtureName } from './fixtures.ts'

const CANNED_FIXES: Readonly<Record<FixtureName, string>> = {
  off_by_one: `export const last_n = (arr, n) => (n === 0 ? [] : arr.slice(-n))
`,
  wrong_comparison: `export const all_above = (arr, threshold) => arr.every((x) => x > threshold)
`,
  swapped_args: `export const safe_divide = (numerator, denominator) => numerator / denominator
`,
  missing_null_guard: `export const initial = (name) => {
  if (name === null || name === undefined || name === '') return '?'
  return name[0].toUpperCase()
}
`,
  reduce_accumulator: `export const sum_numeric = (arr) =>
  arr.reduce((acc, v) => acc + (typeof v === 'number' ? v : 0), 0)
`,
  word_count_unicode: `export const word_count = (s) => {
  const trimmed = s.trim()
  if (trimmed.length === 0) return 0
  return trimmed.split(/\\s+/).length
}
`,
  pad_left: `export const pad_left = (s, width, fill) => {
  if (s.length >= width) return s
  return fill.repeat(width - s.length) + s
}
`,
  parse_duration: `export const parse_duration = (s) => {
  const match = s.match(/^(?:(\\d+)h)?(?:(\\d+)m)?(?:(\\d+)s)?$/)
  if (!match) return null
  if (match[1] === undefined && match[2] === undefined && match[3] === undefined) return null
  const h = Number(match[1] ?? 0)
  const m = Number(match[2] ?? 0)
  const sec = Number(match[3] ?? 0)
  return h * 3600 + m * 60 + sec
}
`,
  group_by_key: `export const group_by_key = (arr, key_fn) => {
  const out = Object.create(null)
  for (const item of arr) {
    const k = key_fn(item)
    if (!out[k]) out[k] = []
    out[k].push(item)
  }
  return out
}
`,
  binary_search_insertion: `export const insertion_index = (arr, target) => {
  let lo = 0
  let hi = arr.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (arr[mid] < target) lo = mid + 1
    else hi = mid
  }
  return lo
}
`,
  memoize_with_ttl: `export const memoize_with_ttl = (fn, ttl_ms) => {
  const cache = new Map()
  return (...args) => {
    const key = JSON.stringify(args)
    const hit = cache.get(key)
    const now = Date.now()
    if (hit && now - hit.at < ttl_ms) return hit.value
    const value = fn(...args)
    cache.set(key, { value, at: now })
    return value
  }
}
`,
  retry_with_backoff: `export const retry_with_backoff = async (async_fn, { max_attempts, base_ms }) => {
  let last_error
  for (let i = 0; i < max_attempts; i += 1) {
    try {
      return await async_fn()
    } catch (e) {
      last_error = e
      if (i < max_attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, base_ms * (2 ** i)))
      }
    }
  }
  throw last_error
}
`,
  event_emitter_once: `export const make_emitter = () => {
  const handlers = new Map()
  const on = (event, handler) => {
    if (!handlers.has(event)) handlers.set(event, [])
    handlers.get(event).push({ handler, once: false })
  }
  const once = (event, handler) => {
    if (!handlers.has(event)) handlers.set(event, [])
    handlers.get(event).push({ handler, once: true })
  }
  const emit = (event, data) => {
    const list = handlers.get(event) ?? []
    const snapshot = list.slice()
    for (const entry of snapshot) {
      if (entry.once) {
        const idx = list.indexOf(entry)
        if (idx !== -1) list.splice(idx, 1)
      }
    }
    for (const entry of snapshot) {
      entry.handler(data)
    }
  }
  return { on, once, emit }
}
`,
}

const matches_tag = (tag: string, name: FixtureName) =>
  (v: unknown): boolean => typeof v === 'string' && v.startsWith(`${tag}[${name}]`)

const CANNED_CRITIQUE_ACCEPT = 'VERDICT: ACCEPT\nREASONS:\n- mock critic: accepting canned fix\n'

/**
 * Build mock responses that return the canned correct fix for every
 * (tag, fixture) combination used by the three configs. One response per
 * `(PROPOSE|REFINE|SYNTH, fixture)` pair, plus a `CRITIQUE` response that
 * always accepts (so the mock smoke test exercises plumbing without the
 * critic blocking convergence).
 *
 * @example
 * const h = make_mock_harness({ responses: build_mock_responses() })
 */
export const build_mock_responses = (): readonly MockResponse[] => {
  const out: MockResponse[] = []
  for (const [name, fix] of Object.entries(CANNED_FIXES)) {
    const fixture_name = name as FixtureName
    for (const tag of ['PROPOSE', 'REFINE', 'SYNTH'] as const) {
      out.push({
        match: matches_tag(tag, fixture_name),
        output: () => fix,
        events: [
          { type: 'message_stop', reason: 'end_turn' },
          { type: 'usage', tokens: 64 },
        ],
      })
    }
    out.push({
      match: matches_tag('CRITIQUE', fixture_name),
      output: () => CANNED_CRITIQUE_ACCEPT,
      events: [
        { type: 'message_stop', reason: 'end_turn' },
        { type: 'usage', tokens: 32 },
      ],
    })
  }
  return out
}

/**
 * Build mock responses that deliberately return a broken PROPOSE for one
 * fixture (and a correct REFINE/SYNTH) so tests can validate that
 * refine_loop actually runs iteration > 0 in mock mode. Used by the
 * iteration-coverage test, not by the main smoke test.
 *
 * @example
 * const responses = build_mock_responses_with_broken_propose('retry_with_backoff')
 * const h = make_mock_harness({ responses })
 * // refine-loop-3 on that fixture will now iterate once before converging.
 */
export const build_mock_responses_with_broken_propose = (
  target: FixtureName
): readonly MockResponse[] => {
  const base = build_mock_responses()
  return base.map((r) => {
    const m = r.match
    if (typeof m !== 'function') return r
    if (!m(`PROPOSE[${target}]`)) return r
    return {
      ...r,
      output: () => 'export const __broken = null\n',
    }
  })
}
