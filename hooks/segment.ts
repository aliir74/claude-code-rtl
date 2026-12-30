/** A run of markdown lines, either prose to shape or code to leave alone. */
export type Block =
  { kind: 'text'; lines: string[] } | { kind: 'code'; lines: string[]; language?: string }

/** Opening or closing fence, with the info string when it opens. */
const FENCE = /^\s{0,3}(```+|~~~+)\s*(\S*)/

/** Four spaces or a tab, the markdown indented-code prefix. */
const INDENT = /^(?: {4}|\t)/

/**
 * Splits markdown into blocks so a caller can shape prose and pass code
 * through untouched. Fence markers are dropped; an indented block keeps its
 * text with the indent stripped. An unterminated fence runs to the end.
 */
export function splitBlocks(markdown: string): Block[] {
  if (markdown === '') return []

  const blocks: Block[] = []
  let text: string[] = []
  let indented: string[] | null = null
  let fenced: { marker: string; language: string; body: string[] } | null = null

  const flushText = (): void => {
    if (text.length > 0) {
      blocks.push({ kind: 'text', lines: text })
      text = []
    }
  }

  const flushIndented = (): void => {
    if (indented) {
      blocks.push({ kind: 'code', lines: indented })
      indented = null
    }
  }

  const flushFenced = (): void => {
    if (fenced) {
      const { body, language } = fenced
      blocks.push(
        language === '' ? { kind: 'code', lines: body } : { kind: 'code', lines: body, language },
      )
      fenced = null
    }
  }

  for (const line of markdown.split('\n')) {
    const fence = FENCE.exec(line)

    if (fenced) {
      // The closing fence uses the opening character and carries no info string.
      if (fence && String(fence[1]).startsWith(fenced.marker) && fence[2] === '') flushFenced()
      else fenced.body.push(line)
      continue
    }

    if (indented) {
      if (INDENT.test(line)) {
        indented.push(line.replace(INDENT, ''))
        continue
      }
      flushIndented()
    }

    if (fence) {
      flushText()
      fenced = { marker: String(fence[1]).charAt(0), language: String(fence[2]), body: [] }
      continue
    }

    if (INDENT.test(line) && text.at(-1) === '') {
      flushText()
      indented = [line.replace(INDENT, '')]
      continue
    }

    text.push(line)
  }

  flushFenced()
  flushIndented()
  flushText()

  return blocks
}

/** A line's leading markdown markers, kept out of the shaped run. */
export type PrefixSplit = { prefix: string; body: string }

/**
 * One leading marker: a bullet (with an optional task checkbox), an ordered
 * marker, a heading, or a blockquote. Applied repeatedly so `> - ` composes.
 */
const PREFIX = /^(\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,3}[.)]\s+|#{1,6}\s+|>\s?))/

/**
 * Peels the leading markdown markers off a line. They stay at the logical
 * start of the row; only `body` is reordered, so a bullet never ends up on
 * the wrong side of its own text.
 */
export function splitPrefix(line: string): PrefixSplit {
  let prefix = ''
  let body = line

  for (;;) {
    const match = PREFIX.exec(body)
    if (!match) break
    const taken = match[0]
    prefix += taken
    body = body.slice(taken.length)
  }

  return { prefix, body }
}

/** A body with its unshapeable runs lifted out. */
export type ProtectedBody = { text: string; tokens: string[] }

/**
 * Runs fribidi must never see.
 *
 * Inline code and URLs are opaque: they have to come back byte-identical, so
 * the whole run is lifted out and never looked inside again.
 *
 * Emphasis is a different problem. `*` and `_` are neutral characters, so
 * bidi floats each marker away from the words it wraps and a reply comes back
 * with stray `**` at the wrong ends. Only the MARKERS are lifted out: a
 * placeholder is made of letters, which is bidi class L, so it stays on its
 * own edge of the span. The text between them has to stay in the line,
 * because staying in the line is the only way it gets shaped at all. Lifting
 * the whole span out instead leaves its Persian in logical order and the
 * terminal then prints that run backwards.
 */
const TOKEN = '`[^`\\n]+`|https?://[^\\s<>()\\]]+|\\*\\*[^*\\n]+\\*\\*|__[^_\\n]+__|\\*[^*\\n]+\\*'

const OPEN = String.fromCharCode(0xe000)
const CLOSE = String.fromCharCode(0xe001)

/** Encodes an index as a..z, aa..az, ba.. so a placeholder carries its own id. */
const letters = (index: number): string => {
  let n = index
  let out = ''
  do {
    out = String.fromCharCode(97 + (n % 26)) + out
    n = Math.floor(n / 26) - 1
  } while (n >= 0)
  return out
}

/** Lifts one run out and returns the placeholder that stands in for it. */
const lift = (tokens: string[], run: string): string => {
  const placeholder = OPEN + letters(tokens.length) + CLOSE
  tokens.push(run)
  return placeholder
}

/**
 * One pass over a body, recursing into what an emphasis span wraps.
 *
 * The regex is rebuilt per call on purpose: a global regex carries its own
 * `lastIndex`, and a nested `replace` with the shared object would reset the
 * position the outer pass is walking.
 */
const protect = (body: string, tokens: string[]): string =>
  body.replace(new RegExp(TOKEN, 'g'), match => {
    // An opaque run: inline code or a URL.
    if (!/^[*_]/.test(match)) return lift(tokens, match)

    // An emphasis span: a marker of one or two characters on each side.
    const size = /^(?:\*\*|__)/.test(match) ? 2 : 1
    const open = lift(tokens, match.slice(0, size))
    const inner = protect(match.slice(size, -size), tokens)
    return open + inner + lift(tokens, match.slice(-size))
  })

/**
 * Replaces the runs fribidi must not reorder with private-use placeholders.
 * The placeholders are letters, so the bidi algorithm treats each one as a
 * plain LTR run and keeps its code points adjacent and in order; the index is
 * encoded in the placeholder itself, so a run that bidi moves elsewhere in
 * the line still restores to the right token.
 */
export function protectTokens(body: string): ProtectedBody {
  const tokens: string[] = []

  return { text: protect(body, tokens), tokens }
}

const PLACEHOLDER = new RegExp(OPEN + '([a-z]+)' + CLOSE, 'g')

const indexOfLetters = (code: string): number => {
  let n = 0
  for (const char of code) n = n * 26 + (char.charCodeAt(0) - 97 + 1)
  return n - 1
}

/** Puts the protected runs back, wherever bidi left their placeholders. */
export function restoreTokens(visual: string, tokens: string[]): string {
  return visual.replace(PLACEHOLDER, (whole, code: string) => {
    const token = tokens[indexOfLetters(code)]
    return token === undefined ? whole : token
  })
}

/** A table row: `| a | b |`, but not the `|---|---|` separator. */
const TABLE_ROW = /^\s*\|.*\|\s*$/
const TABLE_SEPARATOR = /^\s*\|?(\s*:?-+:?\s*\|)+\s*$/

/**
 * Splits a table row into its cells, or returns null when the line is not a
 * row (or is the separator). Each cell is shaped on its own so the pipes keep
 * their columns. An escaped `\|` stays inside its cell.
 */
export function splitTableRow(line: string): string[] | null {
  if (!TABLE_ROW.test(line) || TABLE_SEPARATOR.test(line)) return null

  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  const cells: string[] = []
  let cell = ''

  for (let i = 0; i < inner.length; i += 1) {
    const char = inner.charAt(i)
    if (char === '\\' && inner[i + 1] === '|') {
      cell += '\\|'
      i += 1
      continue
    }
    if (char === '|') {
      cells.push(cell.trim())
      cell = ''
      continue
    }
    cell += char
  }
  cells.push(cell.trim())

  return cells
}

/** Joins shaped cells back into a row. */
export function joinTableRow(cells: string[]): string {
  return '| ' + cells.join(' | ') + ' |'
}
