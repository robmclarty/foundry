// Return a wrapped version of `fn` that caches results by JSON-stringified
// arguments for `ttl_ms` milliseconds. After a cached entry's TTL elapses,
// the next call re-invokes `fn`. Different argument lists cache separately.
export const memoize_with_ttl = (fn, ttl_ms) => {
  const cache = new Map()
  const now = Date.now()
  return (...args) => {
    const key = JSON.stringify(args)
    const hit = cache.get(key)
    if (hit && now - hit.at < ttl_ms) return hit.value
    const value = fn(...args)
    cache.set(key, { value, at: now })
    return value
  }
}
