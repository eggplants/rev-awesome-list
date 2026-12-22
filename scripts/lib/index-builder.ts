/**
 * Turns the crawled lists into the files of `src/lib/format.ts`: what every
 * list links to, turned around into the lists that link to each thing.
 */
import {
  INDEX_VERSION,
  LIST_ARCHIVED,
  paths,
  type IndexMeta,
  type ItemRecord,
  type KeyShard,
  type ListRecord,
  type Occurrence,
  type TermShard,
} from '../../src/lib/format'
import {
  isSplittable,
  keyShard,
  nameKey,
  splitShard,
  termShard,
  tokenize,
} from '../../src/lib/tokens'
import { linkTarget, targetText, type LinkTarget } from '../../src/lib/url'
import { extractLinks } from './markdown'

/** A line of the crawl's output. */
export interface CrawledList {
  /** `owner/repository` */
  fullName: string
  stars: number
  archived: boolean
  readme: string
}

export interface BuildOptions {
  /** Names the directory of the files. */
  build: string
  generatedAt: string
  /** A token of more items than this is not indexed: it would not narrow a search. */
  maxPostings?: number
  /** Items are split into files of about this many bytes. */
  chunkBytes?: number
  /** Addresses and names are split into files of about this many. */
  keysPerShard?: number
  /** A file of tokens larger than this many bytes is split by one more character. */
  termBytes?: number
}

/** Hosts of badges and of the awesome badge's own link: decoration, not entries. */
const NOISE_HOSTS = new Set(['awesome.re', 'badge.fury.io', 'badgen.net', 'img.shields.io'])
const IMAGE_PATH = /\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i
/**
 * Link texts that name the kind of page rather than the thing, as in
 * `Name - Description ([Website](...), [Source Code](...))`.
 */
const GENERIC_TEXTS = new Set([
  'app store',
  'article',
  'blog',
  'clients',
  'code',
  'demo',
  'details',
  'docs',
  'documentation',
  'download',
  'github',
  'google play',
  'here',
  'home',
  'home page',
  'homepage',
  'link',
  'live demo',
  'more',
  'official site',
  'official website',
  'paper',
  'pdf',
  'project',
  'readme',
  'repo',
  'repository',
  'site',
  'source',
  'source code',
  'this',
  'video',
  'web',
  'website',
])
const NAMES_NOTHING = /^[^\p{L}\p{N}]*$/u
const NO_NAME = nameKey('')
const MAX_NAME_LENGTH = 40
/** An item in fewer lists than this is not found by its name, only by its words. */
const MIN_LISTS_OF_NAMED = 2
/** A name of more items than this, as `api` or `docs`, keeps those in the most lists. */
const MAX_ITEMS_OF_NAME = 1000

/** Whether a link's text does not say what the link is to. */
const isGeneric = (text: string) =>
  NAMES_NOTHING.test(text) || GENERIC_TEXTS.has(text.toLowerCase())

const isNoise = (target: LinkTarget) => {
  const [path = ''] = target.key.split('?', 1)
  return NOISE_HOSTS.has(path.split('/', 1)[0] ?? '') || IMAGE_PATH.test(path)
}

interface Mention {
  /** The list, by the order the lists were added in. */
  list: number
  target: LinkTarget
  text: string
  section: string
  context: string
}

/** The most common of `values`; the first of them, when several are as common. */
function mostCommon(values: Iterable<string>): string | undefined {
  const counts = new Map<string, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  let common: string | undefined
  let most = 0
  for (const [value, count] of counts) {
    if (count > most) [common, most] = [value, count]
  }
  return common
}

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export class IndexBuilder {
  readonly #lists: Omit<CrawledList, 'readme'>[] = []
  /** The mentions of each item, by its key: one a list at most. */
  readonly #items = new Map<string, Mention[]>()

  /** Reads the links of a list's README. */
  add({ readme, ...list }: CrawledList): void {
    const index = this.#lists.length
    this.#lists.push(list)
    const itself = `github.com/${list.fullName.toLowerCase()}`
    const mentions = new Map<string, Mention>()
    for (const { href, text, section, context } of extractLinks(readme)) {
      const target = linkTarget(href)
      if (!target || target.key === itself || isNoise(target)) continue
      const known = mentions.get(target.key)
      // A list may link to one thing several times: the link that names it is kept
      if (known && !(isGeneric(known.text) && !isGeneric(text))) continue
      mentions.set(target.key, { list: index, target, text, section, context })
    }
    for (const [key, mention] of mentions) {
      const item = this.#items.get(key)
      if (item) item.push(mention)
      else this.#items.set(key, [mention])
    }
  }

  /** The files of the index, as their paths and contents. `meta.json` comes last. */
  *files({
    build,
    generatedAt,
    maxPostings = 50_000,
    chunkBytes = 16_000,
    keysPerShard = 500,
    termBytes = 100_000,
  }: BuildOptions): Generator<[path: string, content: string]> {
    // Lists are numbered from the most starred, so the lists of an item are in that order too
    const order = this.#lists
      .map((list, index) => ({ list, index }))
      .toSorted(
        (a, b) => b.list.stars - a.list.stars || byCodeUnit(a.list.fullName, b.list.fullName),
      )
    /** The number of each list, by the order the lists were added in. */
    const place: number[] = []
    for (const [rank, { index }] of order.entries()) place[index] = rank
    const lists: ListRecord[] = order.map(({ list }) => [
      list.fullName,
      list.stars,
      list.archived ? LIST_ARCHIVED : 0,
    ])
    yield [paths.lists(build), JSON.stringify(lists)]

    // Items are numbered from the one in the most lists
    const items = [...this.#items].toSorted(
      ([keyA, a], [keyB, b]) => b.length - a.length || byCodeUnit(keyA, keyB),
    )
    /** The items of each name, in the order of their ids. */
    const names = new Map<string, number[]>()
    const postings = new Map<string, number[]>()
    const chunks: number[] = []
    let links = 0
    let chunk: string[] = []
    let bytes = 0

    for (const [id, [key, found]] of items.entries()) {
      const mentions = found.toSorted((a, b) => (place[a.list] ?? 0) - (place[b.list] ?? 0))
      // What most lists call it and spell it, the most starred list deciding between equals
      const texts = mentions.map(mention => mention.text).filter(text => !isGeneric(text))
      const title = mostCommon(texts) ?? ''
      const display = mostCommon(mentions.map(mention => mention.target.display)) ?? key
      const occurrences = mentions.map(({ list, section, context, target }): Occurrence => {
        const rank = place[list] ?? 0
        return target.suffix === ''
          ? [rank, section, context]
          : [rank, section, context, target.suffix]
      })
      const record: ItemRecord = mentions.every(mention => mention.target.insecure)
        ? [display, title, occurrences, 1]
        : [display, title, occurrences]
      links += occurrences.length

      // Called so by the lists, or as a repository: `ripgrep` of BurntSushi/ripgrep.
      // What a single list calls something is too little to put it first
      const repository = key.startsWith('github.com/') ? key.split('/')[2] : undefined
      const called =
        mentions.length < MIN_LISTS_OF_NAMED ? [] : [nameKey(title), nameKey(repository ?? '')]
      for (const name of new Set(called)) {
        // Nobody types the whole title of a paper
        if (name === NO_NAME || name.length > MAX_NAME_LENGTH) continue
        const ids = names.get(name)
        if (!ids) names.set(name, [id])
        else if (ids.length < MAX_ITEMS_OF_NAME) ids.push(id)
      }
      for (const token of tokenize(`${targetText(key)} ${title}`)) {
        const ids = postings.get(token)
        if (ids) ids.push(id)
        else postings.set(token, [id])
      }

      const json = JSON.stringify(record)
      if (chunk.length > 0 && bytes + json.length > chunkBytes) {
        yield [paths.items(build, chunks.length), `[${chunk.join(',')}]`]
        chunks.push(chunk.length)
        chunk = []
        bytes = 0
      }
      chunk.push(json)
      bytes += json.length
    }
    if (chunk.length > 0) {
      yield [paths.items(build, chunks.length), `[${chunk.join(',')}]`]
      chunks.push(chunk.length)
    }

    const keyShards = Math.max(1, Math.ceil((items.length + names.size) / keysPerShard))
    const keys = Array.from({ length: keyShards }, (): KeyShard => [])
    for (const [id, [key]] of items.entries()) keys[keyShard(key, keyShards)]?.push([key, [id]])
    for (const [name, ids] of names) keys[keyShard(name, keyShards)]?.push([name, ids])
    for (const [shard, entries] of keys.entries()) {
      const sorted = entries.toSorted(([a], [b]) => byCodeUnit(a, b))
      yield [paths.keys(build, shard), JSON.stringify(sorted)]
    }

    const stopTokens: string[] = []
    const none = new Set<string>()
    /** The tokens of each file, were none of the files split. */
    const terms = new Map<string, TermShard>()
    for (const [token, ids] of postings) {
      if (ids.length > maxPostings) {
        stopTokens.push(token)
        continue
      }
      const deltas = ids.map((id, i) => id - (ids[i - 1] ?? 0))
      const shard = termShard(token, none)
      const entries = terms.get(shard)
      if (entries) entries.push([token, deltas])
      else terms.set(shard, [[token, deltas]])
    }
    const termShards: string[] = []
    const splitTerms: string[] = []
    // A queue: the files a file is split into are checked for their size in turn
    const queue = [...terms]
    for (let entry = queue.pop(); entry !== undefined; entry = queue.pop()) {
      const [shard, entries] = entry
      const json = JSON.stringify(entries.toSorted(([a], [b]) => byCodeUnit(a, b)))
      if (json.length <= termBytes || !isSplittable(shard) || entries.length === 1) {
        termShards.push(shard)
        yield [paths.terms(build, shard), json]
        continue
      }
      splitTerms.push(shard)
      const parts = new Map<string, TermShard>()
      for (const term of entries) {
        // The token that is the name of the file stays in it
        const part = term[0].length > shard.length ? splitShard(shard, term[0]) : shard
        const group = parts.get(part)
        if (group) group.push(term)
        else parts.set(part, [term])
      }
      for (const [part, group] of parts) {
        if (part !== shard) queue.push([part, group])
        else {
          termShards.push(shard)
          yield [paths.terms(build, shard), JSON.stringify(group)]
        }
      }
    }

    const meta: IndexMeta = {
      version: INDEX_VERSION,
      build,
      generatedAt,
      counts: { lists: lists.length, items: items.length, links },
      chunks,
      keyShards,
      termShards: termShards.toSorted(byCodeUnit),
      splitTerms: splitTerms.toSorted(byCodeUnit),
      stopTokens: stopTokens.toSorted(byCodeUnit),
    }
    yield [paths.meta, JSON.stringify(meta)]
  }
}
