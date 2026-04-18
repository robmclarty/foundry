// Preset — copied into an app by the add-visual-linting skill.
// @projectwallace/css-analyzer emits structural stats about stylesheets.
// Point globs at the app's compiled-CSS output, not source, so the
// numbers reflect what ships.

export default {
  globs: ['dist/**/*.css'],
  thresholds: {
    // Soft ceilings — tune to the project. The skill seeds reasonable
    // defaults; teams tighten them over time as the design system stabilizes.
    'total.declarations': 5000,
    'total.rules': 1500,
    'total.selectors.id': 0,
    'total.selectors.identifiers.average': 3.5,
  },
  output: 'json',
}
