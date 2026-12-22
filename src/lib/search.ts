/**
 * Searches the index of `format.ts` without a server: each search reads the
 * files that hold its tokens, then the files of the items it shows.
 *
 * The page fetches the files; the tests read them from what the builder made.
 */
import {
  INDEX_VERSION,
  LIST_ARCHIVED,
  paths,
  type IndexMeta,
  type ItemRecord,
  type KeyShard,
  type ListRecord,
  type TermShard,
} from './format'
import { isCompletable, keyShard, nameKey, termShard, tokenize } from './tokens'
import { headingAnchor, queryTarget, targetText } from './url'

/** Reads a file of the index as JSON, by its path below `data/`. */
export type Loader = (path: string) => Promise<unknown>

/** A list that links to an item. */
export interface FoundList {
  /** `owner/repository` */
  name: string
  /** The list's README, at the section of the link where that is known. */
  url: string
  stars: number
  archived: boolean
  /** The heading the link is under. */
  section: string
  /** What the list says about the item. */
  context: string
  /** Where the list's link goes: the item, or a path below it. */
  link: string
}

export interface FoundItem {
  id: number
  url: string
  /** The address without `https://`. */
  display: string
  /** What the lists call it, or `''` when none of them names it. */
  title: string
  /** The lists that link to it, most starred first. */
  lists: FoundList[]
}

export interface SearchResult {
  /** How many items match, of which `items` is one page. */
  total: number
  items: FoundItem[]
  /** Words of the query in too many items to search for. */
  ignored: string[]
}

export interface SearchOptions {
  offset?: number
  limit?: number
}

const NONE = new Uint32Array(0)

/** The index of the first entry whose key is not before `key`. */
function lowerBound(entries: readonly (readonly [string, unknown])[], key: string): number {
  let low = 0
  let high = entries.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if ((entries[middle]?.[0] ?? '') < key) low = middle + 1
    else high = middle
  }
  return low
}

function decode(deltas: readonly number[]): Uint32Array {
  const ids = new Uint32Array(deltas.length)
  let id = 0
  for (const [i, delta] of deltas.entries()) ids[i] = id += delta
  return ids
}

/** The ids of both, which are ascending. */
function intersect(a: Uint32Array, b: Uint32Array): Uint32Array {
  const both = new Uint32Array(Math.min(a.length, b.length))
  let count = 0
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const x = a[i] ?? 0
    const y = b[j] ?? 0
    if (x === y) both[count++] = x
    if (x <= y) i++
    if (y <= x) j++
  }
  return both.subarray(0, count)
}

/** The ids of any, ascending. */
function union(sets: readonly Uint32Array[]): Uint32Array {
  if (sets.length <= 1) return sets[0] ?? NONE
  const all = new Uint32Array(sets.reduce((length, set) => length + set.length, 0))
  let offset = 0
  for (const set of sets) {
    all.set(set, offset)
    offset += set.length
  }
  all.sort()
  let count = 0
  for (const id of all) if (count === 0 || all[count - 1] !== id) all[count++] = id
  return all.subarray(0, count)
}

export class SearchIndex {
  readonly meta: IndexMeta
  readonly #load: Loader
  readonly #files = new Map<string, Promise<unknown>>()
  readonly #stopTokens: ReadonlySet<string>
  readonly #termShards: ReadonlySet<string>
  readonly #splitTerms: ReadonlySet<string>
  /** The id of the first item of each `items/N.json`. */
  readonly #firstIds: readonly number[]

  private constructor(meta: IndexMeta, load: Loader) {
    this.meta = meta
    this.#load = load
    this.#stopTokens = new Set(meta.stopTokens)
    this.#termShards = new Set(meta.termShards)
    this.#splitTerms = new Set(meta.splitTerms)
    let next = 0
    this.#firstIds = meta.chunks.map(count => (next += count) - count)
  }

  static async open(load: Loader): Promise<SearchIndex> {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const meta = (await load(paths.meta)) as IndexMeta
    if (meta.version !== INDEX_VERSION) {
      throw new Error(`the index is version ${meta.version}, not ${INDEX_VERSION}`)
    }
    return new SearchIndex(meta, load)
  }

  /** A file of this build, read once. Its shape is what `format.ts` says the builder wrote. */
  #file<T>(path: string): Promise<T> {
    let file = this.#files.get(path)
    if (!file) {
      file = this.#load(path)
      this.#files.set(path, file)
      // A file that could not be read is asked for again by the next search
      file.catch(() => this.#files.delete(path))
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return file as Promise<T>
  }

  /** The ids of the items of a key of `keys/N.json`: an address, or a name. */
  async #known(key: string): Promise<readonly number[]> {
    const shard = keyShard(key, this.meta.keyShards)
    const entries = await this.#file<KeyShard>(paths.keys(this.meta.build, shard))
    const entry = entries[lowerBound(entries, key)]
    return entry?.[0] === key ? entry[1] : []
  }

  /**
   * The ids of the items with `token`, or with `complete`, with a token that
   * starts with it.
   */
  async #withToken(token: string, complete: boolean): Promise<Uint32Array> {
    const shard = termShard(token, this.#splitTerms)
    if (!this.#termShards.has(shard)) return NONE
    const entries = await this.#file<TermShard>(paths.terms(this.meta.build, shard))
    const first = lowerBound(entries, token)
    if (!complete) {
      const exact = entries[first]
      return exact?.[0] === token ? decode(exact[1]) : NONE
    }
    // The tokens are sorted, so those that start with this one follow each other
    const sets: Uint32Array[] = []
    for (let i = first; i < entries.length; i++) {
      const entry = entries[i]
      if (!entry?.[0].startsWith(token)) break
      sets.push(decode(entry[1]))
    }
    return union(sets)
  }

  async #item(id: number, lists: readonly ListRecord[]): Promise<FoundItem | undefined> {
    // The last file whose first item is not after this one
    let low = 0
    let high = this.#firstIds.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if ((this.#firstIds[middle] ?? 0) <= id) low = middle + 1
      else high = middle
    }
    const chunk = low - 1
    const records = await this.#file<ItemRecord[]>(paths.items(this.meta.build, chunk))
    const record = records[id - (this.#firstIds[chunk] ?? 0)]
    if (!record) return undefined
    const [display, title, occurrences, insecure] = record
    const url = `${insecure ? 'http' : 'https'}://${display}`
    return {
      id,
      url,
      display,
      title,
      lists: occurrences.flatMap(([list, section, context, suffix = '']) => {
        const found = lists[list]
        if (!found) return []
        const [name, stars, flags] = found
        // A heading cut short would not be the id of its section
        const anchor = section.endsWith('…') ? '' : headingAnchor(section)
        return {
          name,
          url: `https://github.com/${name}${anchor === '' ? '' : `#${anchor}`}`,
          stars,
          archived: (flags & LIST_ARCHIVED) !== 0,
          section,
          context,
          link: `${url}${suffix}`,
        }
      }),
    }
  }

  /**
   * The items a query finds, best first: the item of the address or
   * `owner/repository` the query is, the items named exactly as the query,
   * then the items with every word of the query in their address or name.
   * Each of these from the item in the most lists. The last word may be
   * unfinished, unless a space follows it.
   */
  async search(
    query: string,
    { offset = 0, limit = 20 }: SearchOptions = {},
  ): Promise<SearchResult> {
    const target = queryTarget(query)
    const words = tokenize(target ? targetText(target.key) : query)
    const tokens = words.filter(word => !this.#stopTokens.has(word))
    const completing = target === undefined && !/\s$/.test(query)
    const last = tokens.length - 1
    const name = nameKey(query)

    const [addressed, named, found] = await Promise.all([
      target ? this.#known(target.key) : [],
      name === nameKey('') ? [] : this.#known(name),
      Promise.all(
        tokens.map((token, i) =>
          this.#withToken(
            token,
            completing && i === last && isCompletable(token, this.#splitTerms),
          ),
        ),
      ),
    ])
    let matching: Uint32Array | undefined
    for (const ids of found) matching = matching ? intersect(matching, ids) : ids

    // A Set keeps the order its values were added in
    const ids = new Set<number>([...addressed, ...named])
    for (const id of matching ?? NONE) ids.add(id)

    const page = [...ids].slice(offset, offset + limit)
    const lists = await this.#file<ListRecord[]>(paths.lists(this.meta.build))
    const items = await Promise.all(page.map(id => this.#item(id, lists)))
    return {
      total: ids.size,
      items: items.filter(item => item !== undefined),
      // The words of an address are not the reader's: nothing to say about them
      ignored: target ? [] : words.filter(word => this.#stopTokens.has(word)),
    }
  }
}
