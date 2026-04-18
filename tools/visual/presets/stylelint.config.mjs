// Preset — copied into an app by the add-visual-linting skill.
// Defaults to stylelint-config-standard. Override specific rules below
// rather than loosening the whole preset.

export default {
  extends: ['stylelint-config-standard'],
  rules: {
    'no-empty-source': null,
    'selector-class-pattern': null,
  },
  ignoreFiles: [
    'dist/**',
    'coverage/**',
    'node_modules/**',
  ],
}
