// Pad `s` on the left with `fill` until its length reaches `width`.
// If `s` is already at least `width` long, return it unchanged.
export const pad_left = (s, width, fill) => {
  const pad_count = width - s.length
  return fill.repeat(pad_count) + s
}
