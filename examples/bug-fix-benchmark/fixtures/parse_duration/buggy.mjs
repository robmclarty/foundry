// Parse duration strings like "1h30m", "45s", "2h", "30m", "0s" into
// total seconds. Supported units: h (hours), m (minutes), s (seconds).
// Any subset of units may appear, in that order. Invalid input returns null.
export const parse_duration = (s) => {
  const match = s.match(/^(\d+)h(\d+)m(\d+)s$/)
  if (!match) return null
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
}
