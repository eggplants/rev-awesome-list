/**
 * The words of the index. The index builder and the search page share these
 * functions: a query is split into tokens exactly as the names of the links
 * were, and looks for each token in the file the builder put it in.
 */

/** Longer runs are hashes and encoded data, which nobody searches for. */
const MAX_TOKEN_LENGTH = 32
const WORD = /[\p{L}\p{N}]+/gu
/** Text written without spaces between words, and whatever is between it. */
const SCRIPT_RUN =
  /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}]+|[^\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}]+/gu
const UNSPACED = /^[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}]/u
const ASCII_PAIR = /^[a-z0-9]{2}/
const ASCII_CHARACTER = /^[a-z0-9]$/
/** The most characters a file of tokens is named by. */
const MAX_TERM_PREFIX = 4
/** How many `terms/_N.json` hold the tokens that do not start with two ASCII characters. */
const OTHER_TERM_SHARDS = 64

/**
 * The tokens of `text`, each once, in order: lowercase runs of letters and
 * digits. Chinese and Japanese have no spaces between words, so a run of
 * theirs becomes its overlapping pairs of characters, and a term matches where
 * all the pairs of the term do.
 */
export function tokenize(text: string): string[] {
  const tokens = new Set<string>()
  for (const word of text.normalize('NFKC').toLowerCase().match(WORD) ?? []) {
    for (const run of word.match(SCRIPT_RUN) ?? []) {
      if (!UNSPACED.test(run)) {
        if (run.length <= MAX_TOKEN_LENGTH) tokens.add(run)
        continue
      }
      const characters = Array.from(run)
      if (characters.length === 1) tokens.add(run)
      for (let i = 0; i + 1 < characters.length; i++) {
        tokens.add(`${characters[i]}${characters[i + 1]}`)
      }
    }
  }
  return [...tokens]
}

/**
 * What `keys/N.json` knows an item by, besides its address: its name, as the
 * tokens of the name in order. Names start with `=`, which no address does.
 */
export function nameKey(name: string): string {
  return `=${tokenize(name).join(' ')}`
}

/** FNV-1a, over UTF-16 code units. */
function hash(text: string): number {
  let value = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    value ^= text.charCodeAt(i)
    value = Math.imul(value, 0x01000193)
  }
  return value >>> 0
}

/** Whether the tokens of the file `name` may be split by their next character. */
export function isSplittable(name: string): boolean {
  return ASCII_PAIR.test(name) && name.length < MAX_TERM_PREFIX && !name.endsWith('_')
}

/** The file of `token` among those that the file `name` is split into. */
export function splitShard(name: string, token: string): string {
  const next = token.charAt(name.length)
  // One file for every character that would not do in a file name
  return `${name}${ASCII_CHARACTER.test(next) ? next : '_'}`
}

/**
 * The `terms/*.json` a token is in. Tokens that start with the same two
 * characters share a file. A file too large is split by the next character
 * of its tokens, and so on: `split` has the names of the files that were, and
 * such a file keeps only the token that is its name.
 */
export function termShard(token: string, split: ReadonlySet<string>): string {
  const pair = ASCII_PAIR.exec(token)
  if (!pair) {
    if (ASCII_CHARACTER.test(token)) return token
    const head = Array.from(token).slice(0, 2).join('')
    return `_${hash(head) % OTHER_TERM_SHARDS}`
  }
  let name = pair[0]
  while (split.has(name) && token.length > name.length) name = splitShard(name, token)
  return name
}

/**
 * Whether every token that starts with `prefix` is in `termShard(prefix)`:
 * not when the prefix is one character, or names a file that was split.
 */
export function isCompletable(prefix: string, split: ReadonlySet<string>): boolean {
  return Array.from(prefix).length >= 2 && !split.has(termShard(prefix, split))
}

/** The `keys/N.json` a key is in, of `count` files. */
export function keyShard(key: string, count: number): number {
  return hash(key) % count
}
