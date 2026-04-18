// JSON-stringify with string passthrough and a fallback for
// non-serializable values (BigInt, circular references, etc.). Several
// packages need the same shape; one definition keeps them in sync.

/**
 * Convert an arbitrary value to a string. Strings pass through unchanged;
 * other values go through `JSON.stringify`, falling back to `String(v)` if
 * the value is not representable as JSON (e.g. circular reference, BigInt).
 *
 * @example
 * safe_stringify('hi')          // → 'hi'
 * safe_stringify({ a: 1 })      // → '{"a":1}'
 * safe_stringify(123n)          // → '123'
 */
export const safe_stringify = (v: unknown): string => {
  if (typeof v === 'string') return v
  try {
    return JSON.stringify(v) ?? String(v)
  } catch {
    return String(v)
  }
}
