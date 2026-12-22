/**
 * Finds the links of a README. This is not a Markdown renderer: it reads a
 * line at a time, which is how awesome lists are written (`- [Name](url) -
 * Description`), and READMEs in other markups still give up their bare URLs.
 * A link the reader would not see as an entry is left out: images, badges
 * (links around nothing but an image) and whatever is in code or a comment.
 */

export interface Link {
  href: string
  /** The link's text without markup, or `''` for a URL written out. */
  text: string
  /** The link's line without markup, and without the link's text at its start. */
  context: string
  /** The heading the link is under, or `''` before the first one. */
  section: string
}

const MAX_CONTEXT_LENGTH = 240
const MAX_SECTION_LENGTH = 80
/** A `]` further than this from its `[` does not close it. */
const MAX_LABEL_LENGTH = 1000

const COMMENT = /<!--[\s\S]*?-->/g
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const ATX_HEADING = /^ {0,3}#{1,6}(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-{2,})[ \t]*$/
const HTML_HEADING = /<h([1-6])\b[^>]*>(.*?)<\/h\1\s*>/i
const DEFINITION = /^ {0,3}\[([^\]^][^\]]*)\]:[ \t]*<?([^\s>]+)>?/
/** A line that a setext underline below it would make a heading. */
const PARAGRAPH = /^(?!\s*(?:[-*+>|#]|\d+[.)]\s))\s*\S/

const AUTOLINK = /<(https?:\/\/[^\s<>]+)>/iy
const ANCHOR_OPEN = /<a\b([^>]*)>/iy
const TAG = /<\/?[a-zA-Z][^>]*>/y
const HREF = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i
const BARE_URL = /https?:\/\/[^\s<>"'`|[\]]+/iy
const BACKTICKS = /`+/y
const ESCAPABLE = /[!-/:-@[-`{-~]/
const WORD_CHARACTER = /[\p{L}\p{N}]/u
const ESCAPE = /\\([!-/:-@[-`{-~])/g

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function decodeEntities(text: string): string {
  if (!text.includes('&')) return text
  return text.replaceAll(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
    if (!name.startsWith('#')) return ENTITIES[name.toLowerCase()] ?? entity
    const code =
      name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity
  })
}

function truncate(text: string, length: number): string {
  if (text.length <= length) return text
  // By code point, so that no character is cut in half
  return `${Array.from(text)
    .slice(0, length - 1)
    .join('')
    .trimEnd()}…`
}

/** Text as read: without entities and runs of spaces. */
function tidy(text: string): string {
  return decodeEntities(text).replaceAll(/\s+/g, ' ').trim()
}

/** A line as read: `tidy`, and without what makes it a list item, a quote or a table row. */
function tidyLine(text: string): string {
  const content = text.replace(/^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)?(?:\[[ xX]\]\s+)?/, '')
  if (!content.includes('|')) return tidy(content)
  return content
    .split('|')
    .map(tidy)
    .filter(cell => cell !== '' && !/^:?-+:?$/.test(cell))
    .join(' | ')
}

const normalizeLabel = (label: string) => label.trim().replaceAll(/\s+/g, ' ').toLowerCase()

/** The index of the `]` that closes the `[` at `open`, or -1. */
function closingBracket(source: string, open: number): number {
  const end = Math.min(source.length, open + MAX_LABEL_LENGTH)
  let depth = 0
  for (let i = open; i < end; i++) {
    const character = source[i]
    if (character === '\\') i++
    else if (character === '[') depth++
    else if (character === ']' && --depth === 0) return i
  }
  return -1
}

const isBlank = (character: string | undefined) => character === ' ' || character === '\t'

/** The destination of an inline link whose `(` is at `open`, and where the link ends. */
function destination(source: string, open: number): { href: string; end: number } | undefined {
  let i = open + 1
  while (isBlank(source[i])) i++
  let href: string
  if (source[i] === '<') {
    const close = source.indexOf('>', i)
    if (close === -1) return undefined
    href = source.slice(i + 1, close)
    i = close + 1
  } else {
    const start = i
    for (let depth = 0; i < source.length; i++) {
      const character = source[i]
      if (character === '\\') i++
      else if (character === '(') depth++
      else if (character === ')' && depth-- === 0) break
      else if (isBlank(character)) break
    }
    href = source.slice(start, i)
  }
  while (isBlank(source[i])) i++
  const quote = source[i]
  if (quote === '"' || quote === "'" || quote === '(') {
    const close = source.indexOf(quote === '(' ? ')' : quote, i + 1)
    if (close === -1) return undefined
    i = close + 1
    while (isBlank(source[i])) i++
  }
  if (source[i] !== ')' || href === '') return undefined
  return { href: decodeEntities(href.replaceAll(ESCAPE, '$1')), end: i + 1 }
}

/** A URL written out in text ends before the punctuation of its sentence. */
function trimBareUrl(url: string): string {
  let end = url.length
  for (;;) {
    const last = url[end - 1]
    if (last === undefined) break
    if ('.,;:!?*_~'.includes(last)) end--
    else if (last === ')') {
      const text = url.slice(0, end)
      if (text.split(')').length <= text.split('(').length) break
      end--
    } else break
  }
  return url.slice(0, end)
}

interface Inline {
  /** The text without markup; not yet `tidy`. */
  plain: string
  links: { href: string; text: string }[]
}

function matchAt(pattern: RegExp, source: string, index: number): RegExpExecArray | null {
  pattern.lastIndex = index
  return pattern.exec(source)
}

/** Reads the inline markup of one line. */
function inline(source: string, references: ReadonlyMap<string, string>): Inline {
  const links: Inline['links'] = []
  let plain = ''
  let lowered: string | undefined
  let i = 0
  while (i < source.length) {
    const character = source.charAt(i)

    if (character === '\\' && ESCAPABLE.test(source.charAt(i + 1))) {
      plain += source.charAt(i + 1)
      i += 2
      continue
    }

    if (character === '`') {
      const ticks = matchAt(BACKTICKS, source, i)?.[0] ?? '`'
      const close = source.indexOf(ticks, i + ticks.length)
      if (close === -1) {
        plain += ticks
        i += ticks.length
      } else {
        // Code is text, and nothing in it is a link
        plain += source.slice(i + ticks.length, close)
        i = close + ticks.length
      }
      continue
    }

    if (character === '!' && source[i + 1] === '[') {
      const close = closingBracket(source, i + 1)
      if (close !== -1) {
        const next = source[close + 1]
        const inlineEnd = next === '(' ? destination(source, close + 1)?.end : undefined
        const referenceEnd = next === '[' ? source.indexOf(']', close + 2) + 1 : 0
        // Images say nothing: neither they nor their alternative text are kept
        i = inlineEnd ?? (referenceEnd > 0 ? referenceEnd : close + 1)
        continue
      }
    }

    if (character === '[') {
      const close = closingBracket(source, i)
      if (close !== -1) {
        const label = source.slice(i + 1, close)
        let href: string | undefined
        let end = close + 1
        if (source[end] === '(') {
          const found = destination(source, end)
          href = found?.href
          end = found?.end ?? end
        } else if (source[end] === '[') {
          const close2 = source.indexOf(']', end + 1)
          if (close2 !== -1) {
            const name = source.slice(end + 1, close2)
            href = references.get(normalizeLabel(name === '' ? label : name))
            end = close2 + 1
          }
        } else {
          href = references.get(normalizeLabel(label))
        }
        if (href !== undefined) {
          const inner = inline(label, references)
          const text = tidy(inner.plain)
          // A link around nothing but an image is a badge or a logo
          if (text !== '') links.push({ href, text })
          plain += inner.plain
          i = end
          continue
        }
      }
    }

    if (character === '<') {
      const autolink = matchAt(AUTOLINK, source, i)
      if (autolink?.[1] !== undefined) {
        links.push({ href: autolink[1], text: '' })
        plain += autolink[1]
        i += autolink[0].length
        continue
      }
      const anchor = matchAt(ANCHOR_OPEN, source, i)
      if (anchor) {
        const tagEnd = i + anchor[0].length
        const attribute = HREF.exec(anchor[1] ?? '')
        const href = attribute?.[1] ?? attribute?.[2] ?? attribute?.[3]
        lowered ??= source.toLowerCase()
        const close = lowered.indexOf('</a>', tagEnd)
        // An anchor that ends on a later line is left out: its text is unknown
        if (href === undefined || close === -1) {
          i = tagEnd
          continue
        }
        const inner = inline(source.slice(tagEnd, close), references)
        const text = tidy(inner.plain)
        if (text !== '') links.push({ href: decodeEntities(href), text })
        plain += inner.plain
        i = close + '</a>'.length
        continue
      }
      const tag = matchAt(TAG, source, i)
      if (tag) {
        plain += ' '
        i += tag[0].length
        continue
      }
    }

    if (
      (character === 'h' || character === 'H') &&
      // Not the rest of a word, and not the value of an attribute of a tag
      // that began on a line above
      !/[\w/"'=]/.test(source.charAt(i - 1))
    ) {
      const match = matchAt(BARE_URL, source, i)
      if (match) {
        const url = trimBareUrl(match[0])
        links.push({ href: url, text: '' })
        plain += url
        i += url.length
        continue
      }
    }

    // Emphasis marks are not text. An underscore inside a word is: snake_case
    if (character === '*' || (character === '~' && source[i + 1] === '~')) {
      i += character === '~' ? 2 : 1
      continue
    }
    if (
      character === '_' &&
      !(WORD_CHARACTER.test(source.charAt(i - 1)) && WORD_CHARACTER.test(source.charAt(i + 1)))
    ) {
      i++
      continue
    }

    plain += character
    i++
  }
  return { plain, links }
}

/** The links of a README in Markdown, in order. */
export function extractLinks(markdown: string): Link[] {
  const lines = markdown
    .replaceAll(/\r\n?/g, '\n')
    .replaceAll(COMMENT, comment => comment.replaceAll(/[^\n]/g, ''))
    .split('\n')

  const references = new Map<string, string>()
  for (const line of lines) {
    const definition = DEFINITION.exec(line)
    if (definition?.[1] === undefined || definition[2] === undefined) continue
    const label = normalizeLabel(definition[1])
    // The first definition of a label is the one that counts
    if (!references.has(label)) references.set(label, definition[2])
  }

  const links: Link[] = []
  let section = ''
  let fence: string | undefined
  /** The line above, if a setext underline would make it a heading. */
  let paragraph = ''
  for (const line of lines) {
    const fenced = FENCE.exec(line)
    const marker = fenced?.[1]
    if (fence !== undefined) {
      const closes =
        marker !== undefined &&
        marker.startsWith(fence.charAt(0)) &&
        marker.length >= fence.length &&
        fenced?.[2]?.trim() === ''
      if (closes) fence = undefined
      continue
    }
    // A line of code between backticks, all on one line, is not a fence
    if (marker !== undefined && !(marker.startsWith('`') && fenced?.[2]?.includes('`'))) {
      fence = marker
      paragraph = ''
      continue
    }
    if (DEFINITION.test(line)) {
      paragraph = ''
      continue
    }
    if (paragraph !== '' && SETEXT_UNDERLINE.test(line)) {
      section = truncate(tidyLine(inline(paragraph, references).plain), MAX_SECTION_LENGTH)
      paragraph = ''
      continue
    }

    const atx = ATX_HEADING.exec(line)
    const parsed = inline(atx ? (atx[1] ?? '') : line, references)
    const plain = tidyLine(parsed.plain)
    if (atx) {
      section = truncate(plain, MAX_SECTION_LENGTH)
    } else {
      const heading = HTML_HEADING.exec(line)?.[2]
      if (heading !== undefined) {
        section = truncate(tidyLine(inline(heading, references).plain), MAX_SECTION_LENGTH)
      }
    }
    for (const { href, text } of parsed.links) {
      const rest =
        text !== '' && plain.startsWith(text)
          ? plain.slice(text.length).replace(/^[\s\-–—:|·,.]+/u, '')
          : plain
      links.push({ href, text, context: truncate(rest, MAX_CONTEXT_LENGTH), section })
    }
    paragraph = !atx && PARAGRAPH.test(line) ? line : ''
  }
  return links
}
