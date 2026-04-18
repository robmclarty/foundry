// Return the leftmost index at which `target` could be inserted into the
// sorted `arr` to keep it sorted ascending. When `target` equals existing
// element(s), the returned index points at the first such element (i.e.
// insertion goes to the LEFT of equal elements). Result is in [0, arr.length].
export const insertion_index = (arr, target) => {
  let lo = 0
  let hi = arr.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (arr[mid] <= target) lo = mid + 1
    else hi = mid - 1
  }
  return lo
}
