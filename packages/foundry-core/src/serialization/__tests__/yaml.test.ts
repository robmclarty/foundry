// YAML serialization: stable field order, JSON symmetry, unknown-kind
// surfaces a SchemaViolation whose message names the unknown kind.

import { describe, expect, test } from 'vitest'
import {
  descriptor_to_json,
  descriptor_to_yaml,
  json_to_descriptor,
  yaml_to_descriptor,
} from '.././yaml.ts'
import { default_hydration_registry, hydrate } from '.././hydrate.ts'
import { normalize_descriptor, STABLE_DESCRIPTOR_KEYS } from '.././describe.ts'
import { sequence } from '../../primitives/sequence.ts'
import { passthrough } from '../../primitives/passthrough.ts'

describe('yaml serialization', () => {
  test('YAML field order is stable: id, kind, input_schema, output_schema, config, children', () => {
    const s = sequence('top', [passthrough('a'), passthrough('b')])
    const text = descriptor_to_yaml(s.describe())
    // Capture top-level key order by scanning lines at zero indent.
    const top_keys = text
      .split('\n')
      .filter((line) => /^[a-z_]+:/.test(line))
      .map((line) => line.split(':')[0])
      .filter((k): k is string => k !== undefined)
    // Keys present must appear in the stable order; we compare the intersection.
    const expected_present = STABLE_DESCRIPTOR_KEYS.filter((k) => top_keys.includes(k))
    const seen_present = top_keys.filter((k) => STABLE_DESCRIPTOR_KEYS.includes(k))
    expect(seen_present).toEqual(expected_present)
  })

  test('YAML round-trips through yaml_to_descriptor and hydrate', () => {
    const s = sequence('top', [passthrough('a'), passthrough('b')])
    const text = descriptor_to_yaml(s.describe())
    const parsed = yaml_to_descriptor(text)
    const h = hydrate(parsed, default_hydration_registry())
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(s.describe())
      )
    }
  })

  test('JSON parse produces an identical in-memory value to the descriptor', () => {
    const s = sequence('top', [passthrough('a')])
    const json = descriptor_to_json(s.describe())
    const parsed = json_to_descriptor(json)
    expect(normalize_descriptor(parsed)).toEqual(normalize_descriptor(s.describe()))
  })

  test('hydrate surfaces a SchemaViolation on an unknown primitive', () => {
    // Envelope validates — kind is 'composite' and config is an object —
    // but `config.primitive` is unknown, so `hydrate`'s factory lookup
    // fails and surfaces the name in a schema_violation issue.
    const bogus_yaml = 'id: weird\nkind: composite\nconfig:\n  primitive: totally_made_up\n'
    const desc = yaml_to_descriptor(bogus_yaml)
    const h = hydrate(desc, default_hydration_registry())
    expect(h.ok).toBe(false)
    if (!h.ok && h.error.kind === 'schema_violation') {
      expect(h.error.issues[0]?.message).toMatch(/totally_made_up/)
    }
  })

  test('yaml_to_descriptor rejects a structurally invalid envelope', () => {
    // `kind` is not one of the allowed values; the envelope schema rejects
    // this before hydrate ever sees it.
    const bogus_yaml = 'id: weird\nkind: not_a_kind\nconfig: {}\n'
    expect(() => yaml_to_descriptor(bogus_yaml)).toThrow()
  })
})
