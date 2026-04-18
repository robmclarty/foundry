// ANSI-coloured status sigils lifted straight from the alpha design brief.
// Kept local to the example so each demo is self-contained; the constants
// are deliberately module-level so snapshot tests can assert an exact byte
// sequence.
//
// | State    | Glyph | Hex       | ANSI (foreground)  |
// |----------|-------|-----------|--------------------|
// | running  | `●`   | `#ff6b1a` | 38;2;255;107;26    |
// | idle     | `○`   | `#0b6e7f` | 38;2;11;110;127    |
// | success  | `✓`   | `#2ecc71` | 38;2;46;204;113    |
// | failure  | `✗`   | `#e63946` | 38;2;230;57;70     |
// | warning  | `▲`   | `#ffd60a` | 38;2;255;214;10    |

const ANSI_RESET = '\u001B[0m'

const CSI = (code: string): string => `\u001B[${code}m`

const fg = (ansi: string, glyph: string): string => `${CSI(ansi)}${glyph}${ANSI_RESET}`

// Design-brief status sigils. Each is `ESC[...m<glyph>ESC[0m`, i.e. a single
// coloured glyph followed by a reset.
const SIGILS = {
  running: fg('38;2;255;107;26', '\u25CF'),
  idle: fg('38;2;11;110;127', '\u25CB'),
  success: fg('38;2;46;204;113', '\u2713'),
  failure: fg('38;2;230;57;70', '\u2717'),
  warning: fg('38;2;255;214;10', '\u25B2'),
} as const

type SigilName = keyof typeof SIGILS

/** Returns a line of the shape `<sigil> <text>`. */
export const sigil_line = (name: SigilName, text: string): string =>
  `${SIGILS[name]} ${text}`
