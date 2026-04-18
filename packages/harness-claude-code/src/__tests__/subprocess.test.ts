// Unit tests for the subprocess layer: process registry wiring and the
// SIGTERM → SIGKILL escalation path.

import { describe, expect, test } from 'vitest'

import { escalate_termination, make_process_registry } from '.././subprocess.ts'
import { make_fake_spawn } from '.././test-helpers.ts'

describe('process registry', () => {
  test('kill_all signals every live child', () => {
    const registry = make_process_registry()
    const fake_a = make_fake_spawn({ respect_signals: true, ignore_sigterm: false })
    const fake_b = make_fake_spawn({ respect_signals: true, ignore_sigterm: false })
    const proc_a = fake_a.spawn({ argv: [], cwd: '.' })
    const proc_b = fake_b.spawn({ argv: [], cwd: '.' })

    registry.add(proc_a)
    registry.add(proc_b)
    registry.kill_all('SIGTERM')

    expect(fake_a.calls[0]?.signals_received).toEqual(['SIGTERM'])
    expect(fake_b.calls[0]?.signals_received).toEqual(['SIGTERM'])
  })

  test('remove drops the process from the registry', () => {
    const registry = make_process_registry()
    const fake = make_fake_spawn({ respect_signals: true })
    const proc = fake.spawn({ argv: [], cwd: '.' })

    registry.add(proc)
    expect(registry.size()).toBe(1)
    registry.remove(proc)
    expect(registry.size()).toBe(0)
  })
})

describe('escalate_termination', () => {
  test('sends SIGTERM first and escalates to SIGKILL when ignored', async () => {
    const fake = make_fake_spawn({ respect_signals: true, ignore_sigterm: true })
    const proc = fake.spawn({ argv: [], cwd: '.' })

    await escalate_termination(proc, 30)

    const signals = fake.calls[0]?.signals_received ?? []
    expect(signals).toEqual(['SIGTERM', 'SIGKILL'])
  })

  test('stops at SIGTERM when the process honors the signal inside the grace', async () => {
    const fake = make_fake_spawn({ respect_signals: true, sigterm_grace_ms: 5 })
    const proc = fake.spawn({ argv: [], cwd: '.' })

    const exit = await escalate_termination(proc, 50)

    expect(fake.calls[0]?.signals_received).toEqual(['SIGTERM'])
    expect(exit.signal).toBe('SIGTERM')
  })
})
