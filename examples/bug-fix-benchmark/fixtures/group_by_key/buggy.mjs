// Group `arr` into an object of arrays keyed by `key_fn(item)`.
// The returned object must only contain the keys produced by `key_fn`;
// it must not inherit any properties from Object.prototype.
export const group_by_key = (arr, key_fn) => {
  const out = {}
  for (const item of arr) {
    const k = key_fn(item)
    if (!out[k]) out[k] = []
    out[k].push(item)
  }
  return out
}
