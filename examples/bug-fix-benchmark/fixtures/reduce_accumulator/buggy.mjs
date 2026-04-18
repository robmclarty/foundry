// Sum the numeric values of an array. Non-numbers are treated as 0.
export const sum_numeric = (arr) =>
  arr.reduce((acc, v) => acc + (typeof v === 'number' ? v : 0))
