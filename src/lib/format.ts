/**
 * The files of the search index, as `scripts/build-index.ts` writes them into
 * `public/data` and the search page reads them. There is no server: a search
 * fetches `meta.json`, then only the few files that hold its tokens and the
 * items it shows.
 *
 * Every file but `meta.json` is in a directory named after the build, so a
 * page that has read one build's `meta.json` never reads another build's file.
 */

export const INDEX_VERSION = 1

/** `meta.json` */
export interface IndexMeta {
  version: number
  /** The directory of this build's files. */
  build: string
  /** When the lists were crawled, as an ISO 8601 date and time. */
  generatedAt: string
  counts: {
    /** Awesome lists. */
    lists: number
    /** Distinct things the lists link to. */
    items: number
    /** Links from a list to an item. */
    links: number
  }
  /** How many items each `items/N.json` holds. Ids start at 0 and go on from file to file. */
  chunks: number[]
  /** How many `keys/N.json` there are. */
  keyShards: number
  /** The names of the `terms/*.json` there are. */
  termShards: string[]
  /** Those of them whose tokens are in files with one more character in their names. */
  splitTerms: string[]
  /** Tokens of too many items to be worth a search: they are left out of the index. */
  stopTokens: string[]
}

/** Set in `ListRecord`'s flags when the repository is archived. */
export const LIST_ARCHIVED = 1

/** `lists.json`: every list, most starred first. Items name a list by its place here. */
export type ListRecord = [fullName: string, stars: number, flags: number]

/** Where a list links to an item. `suffix` is the path below a GitHub repository. */
export type Occurrence = [list: number, section: string, context: string, suffix?: string]

/**
 * `items/N.json`: `chunks[N]` items, in the order of their ids.
 * Ids number the items from the one in the most lists, so the smallest ids of
 * a search are its best results. Occurrences are in the order of the lists.
 */
export type ItemRecord = [
  display: string,
  title: string,
  occurrences: Occurrence[],
  /** 1 when no list links to it with `https:`. */
  insecure?: 1,
]

/**
 * `terms/S.json`: the tokens `termShard` puts in S, sorted, each with the ids
 * of the items it is a token of. The ids ascend and are stored as the first
 * one, then each one's difference from the one before.
 */
export type TermShard = [token: string, ids: number[]][]

/**
 * `keys/N.json`: what `keyShard` puts in N, sorted, each with the ascending
 * ids of its items. A key of a link (`url.ts`) has one item. A name
 * (`nameKey`) has those called just that, by the lists or as a repository.
 */
export type KeyShard = [key: string, ids: number[]][]

export const paths = {
  meta: 'meta.json',
  lists: (build: string) => `${build}/lists.json`,
  items: (build: string, chunk: number) => `${build}/items/${chunk}.json`,
  terms: (build: string, shard: string) => `${build}/terms/${shard}.json`,
  keys: (build: string, shard: number) => `${build}/keys/${shard}.json`,
}
