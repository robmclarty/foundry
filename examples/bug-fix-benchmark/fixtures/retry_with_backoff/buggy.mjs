// Call `async_fn` until it resolves or `max_attempts` is reached. Between
// attempts, wait `base_ms * 2^attempt_index` ms (0, base_ms, 2*base_ms, ...).
// If all attempts fail, reject with the last error. Resolves with the
// fn's resolved value on first success.
export const retry_with_backoff = async (async_fn, { max_attempts, base_ms }) => {
  let last_error
  for (let i = 0; i < max_attempts - 1; i += 1) {
    try {
      return await async_fn()
    } catch (e) {
      last_error = e
      await new Promise((resolve) => setTimeout(resolve, base_ms * (2 ** i)))
    }
  }
  throw last_error
}
