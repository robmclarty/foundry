// Parse a JSON string into a `{ type: string, ... }` shape. Used at any
// boundary where we ingest a provider's line-delimited JSON stream and need
// to dispatch on a tag field before deciding what to do. Returns a
// discriminated union so the caller can distinguish syntax errors
// (unrecoverable) from shape mismatches (typically recoverable drops).

import { z } from 'zod'

/**
 * An object shape carrying a string `type` discriminator and any number of
 * additional fields. The union at the end is how consumers should branch.
 *
 * @example
 * const r = parse_tagged_object('{"type":"assistant","message":{}}')
 * if (r.kind === 'ok') console.log(r.value.type)
 */
export type TaggedObject = { readonly type: string } & Readonly<Record<string, unknown>>

/**
 * Outcome of {@link parse_tagged_object}. `ok` carries the parsed object;
 * `syntax_error` and `shape_mismatch` carry the underlying error's message
 * so callers can surface diagnostic context.
 *
 * @example
 * const r: ParseTaggedObjectResult = parse_tagged_object('{"type":"init"}')
 * if (r.kind === 'ok') console.log(r.value.type)
 */
export type ParseTaggedObjectResult =
  | { readonly kind: 'ok'; readonly value: TaggedObject }
  | { readonly kind: 'syntax_error'; readonly message: string }
  | { readonly kind: 'shape_mismatch'; readonly message: string }

const TAGGED_OBJECT_SCHEMA = z
  .object({ type: z.string() })
  .catchall(z.unknown())

/**
 * Parse `raw` as JSON and validate it as a {@link TaggedObject}. Never
 * throws; failures come back through the `kind` discriminator. `SyntaxError`
 * from `JSON.parse` becomes `syntax_error`; any other validation failure
 * becomes `shape_mismatch`.
 *
 * @example
 * const r = parse_tagged_object(line)
 * switch (r.kind) {
 *   case 'ok': handle(r.value); break
 *   case 'syntax_error': fail(r.message); break
 *   case 'shape_mismatch': drop(r.message); break
 * }
 */
export const parse_tagged_object = (raw: string): ParseTaggedObjectResult => {
  try {
    const value = TAGGED_OBJECT_SCHEMA.parse(JSON.parse(raw))
    return { kind: 'ok', value: value as TaggedObject }
  } catch (cause) {
    if (cause instanceof SyntaxError) {
      return { kind: 'syntax_error', message: cause.message }
    }
    return {
      kind: 'shape_mismatch',
      message: cause instanceof Error ? cause.message : String(cause),
    }
  }
}
