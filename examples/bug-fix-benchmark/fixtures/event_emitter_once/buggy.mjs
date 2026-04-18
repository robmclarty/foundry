// Build a simple event emitter with `on`, `once`, and `emit`.
// `on(event, handler)` registers a persistent handler.
// `once(event, handler)` registers a handler that fires at most ONCE,
// even if the handler itself re-emits the same event synchronously.
// `emit(event, data)` calls all currently-registered handlers for `event`.
export const make_emitter = () => {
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
    for (const entry of list) {
      entry.handler(data)
      if (entry.once) list.splice(list.indexOf(entry), 1)
    }
  }
  return { on, once, emit }
}
