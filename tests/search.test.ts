import { expect, test } from 'bun:test'
import type { IndexMeta, ListRecord } from '../src/lib/format'
import { SearchIndex } from '../src/lib/search'
import { buildFiles, loaderOf } from './fixture'

const files = buildFiles()
const index = await SearchIndex.open(loaderOf(files))
const displays = async (query: string, options = {}) =>
  (await index.search(query, options)).items.map(item => item.display)
/** What each of the queries finds, in `searched` and in the index above. */
const compared = (searched: SearchIndex, queries: readonly string[]) =>
  Promise.all(queries.map(async query => [await searched.search(query), await index.search(query)]))

test('the index counts what it holds', () => {
  expect(index.meta.counts).toEqual({ lists: 3, items: 12, links: 19 })
  const lists = JSON.parse(files.get('test/lists.json') ?? '') as ListRecord[]
  expect(lists).toEqual([
    ['bob/awesome-rust', 900, 1],
    ['alice/awesome-shell', 300, 0],
    ['carol/awesome-cli', 50, 0],
  ])
})

test('owner/repository finds the lists that link to the repository', async () => {
  const { total, items } = await index.search('BurntSushi/ripgrep')
  expect(total).toBe(1)
  expect(items[0]).toMatchObject({
    url: 'https://github.com/BurntSushi/ripgrep',
    display: 'github.com/BurntSushi/ripgrep',
    title: 'ripgrep',
  })
  expect(items[0]?.lists).toEqual([
    {
      name: 'bob/awesome-rust',
      url: 'https://github.com/bob/awesome-rust#applications',
      stars: 900,
      archived: true,
      section: 'Applications',
      context: 'recursively search directories',
      link: 'https://github.com/BurntSushi/ripgrep',
    },
    {
      name: 'alice/awesome-shell',
      url: 'https://github.com/alice/awesome-shell#search',
      stars: 300,
      archived: false,
      section: 'Search',
      context: 'Fast grep.',
      link: 'https://github.com/BurntSushi/ripgrep',
    },
    {
      name: 'carol/awesome-cli',
      url: 'https://github.com/carol/awesome-cli#tools',
      stars: 50,
      archived: false,
      section: 'Tools',
      context: 'grep, but fast',
      link: 'https://github.com/BurntSushi/ripgrep',
    },
  ])
})

test('an address finds its item, however it is written', async () => {
  const repository = [
    'https://github.com/burntsushi/ripgrep/issues?q=is%3Aopen',
    'github.com/BurntSushi/ripgrep',
    'burntsushi/RIPGREP',
  ]
  expect(await Promise.all(repository.map(query => displays(query)))).toEqual(
    repository.map(() => ['github.com/BurntSushi/ripgrep']),
  )
  const site = ['sqlite.org', 'https://www.sqlite.org/', 'http://sqlite.org']
  expect(await Promise.all(site.map(query => displays(query)))).toEqual(
    site.map(() => ['sqlite.org']),
  )
})

test('an item linked with https by any list is opened with https', async () => {
  const [sqlite] = (await index.search('sqlite.org')).items
  expect(sqlite?.url).toBe('https://sqlite.org')
  expect(sqlite?.lists.map(found => found.name)).toEqual([
    'alice/awesome-shell',
    'carol/awesome-cli',
  ])
  const [old] = (await index.search('old.example/page')).items
  expect(old?.url).toBe('http://old.example/page')
})

test('words find items by address and name, those in the most lists first', async () => {
  expect(await displays('ripgrep')).toEqual([
    'github.com/BurntSushi/ripgrep',
    'github.com/phiresky/ripgrep-all',
    'ripgrep.dev',
  ])
  expect(await displays('sharkdp fd')).toEqual(['github.com/sharkdp/fd'])
  expect(await displays('fd sharkdp')).toEqual(['github.com/sharkdp/fd'])
  expect(await displays('ripgrep pdf')).toEqual([])
  expect(await displays('機械学習')).toEqual(['example.jp/ml'])
})

test('an item named exactly as the query comes before those in more lists', async () => {
  expect(await displays('bat')).toEqual(['github.com/sharkdp/bat', 'example.com/bat-tools'])
  expect(await displays('Bat Tools')).toEqual(['example.com/bat-tools'])
  // The name of a repository, as well as what the lists call it
  expect(await displays('fd')).toEqual(['github.com/sharkdp/fd', 'example.org/fd'])
  expect((await displays('ripgrep'))[0]).toBe('github.com/BurntSushi/ripgrep')
})

test('the last word may be unfinished, unless a space ends it', async () => {
  expect(await displays('rip')).toEqual([
    'github.com/BurntSushi/ripgrep',
    'github.com/phiresky/ripgrep-all',
    'ripgrep.dev',
  ])
  expect(await displays('ri')).toEqual([
    'github.com/BurntSushi/ripgrep',
    'github.com/phiresky/ripgrep-all',
    'github.com/Textualize/rich',
    'ripgrep.dev',
  ])
  expect(await displays('fd')).toEqual(['github.com/sharkdp/fd', 'example.org/fd'])
  expect(await displays('rich')).toEqual(['github.com/Textualize/rich'])
  expect(await displays('ric ')).toEqual([])
  expect(await displays('r')).toEqual([])
  expect(await displays('rip sharkdp')).toEqual([])
})

test('a link that names the item replaces one that does not', async () => {
  const [site] = (await index.search('ripgrep.dev')).items
  expect(site?.title).toBe('ripgrep site')
  expect(site?.lists).toHaveLength(1)
})

test('a list links to a repository once, by its first link that names it', async () => {
  const [ripgrep] = (await index.search('BurntSushi/ripgrep')).items
  const alice = ripgrep?.lists.find(found => found.name === 'alice/awesome-shell')
  expect(alice?.link).toBe('https://github.com/BurntSushi/ripgrep')
})

test('a link below a repository is kept with its path', async () => {
  const [bat] = (await index.search('sharkdp/bat')).items
  expect(bat).toMatchObject({ url: 'https://github.com/sharkdp/bat', title: 'bat' })
  expect(bat?.lists.map(found => found.link)).toEqual([
    'https://github.com/sharkdp/bat',
    'https://github.com/sharkdp/bat/blob/master/doc/config.md',
  ])
})

test('a heading with punctuation is linked by the id GitHub gives it', async () => {
  const [old] = (await index.search('old.example/page')).items
  expect(old?.lists[0]?.url).toBe('https://github.com/alice/awesome-shell#other-new')
})

test("a list's links to itself are not items", async () => {
  expect((await index.search('alice/awesome-shell')).total).toBe(0)
  expect(await displays('contributing')).toEqual([])
})

test('results come a page at a time', async () => {
  const first = await index.search('ri', { limit: 3 })
  expect(first.total).toBe(4)
  expect(first.items).toHaveLength(3)
  expect(await displays('ri', { offset: 3, limit: 3 })).toEqual(['ripgrep.dev'])
  expect(await displays('ri', { offset: 4 })).toEqual([])
})

test('a word of too many items is not searched for, and says so', async () => {
  const common = await SearchIndex.open(loaderOf(buildFiles(undefined, { maxPostings: 2 })))
  expect(common.meta.stopTokens).toEqual(['example', 'ripgrep'])
  expect(await common.search('ripgrep fast')).toEqual({ total: 0, items: [], ignored: ['ripgrep'] })
  // The item called just that is still found, and so is an address with the word
  const called = await common.search('ripgrep')
  expect(called.items.map(item => item.display)).toEqual(['github.com/BurntSushi/ripgrep'])
  expect(called.ignored).toEqual(['ripgrep'])
  const addressed = await common.search('BurntSushi/ripgrep')
  expect(addressed.items.map(item => item.display)).toEqual(['github.com/BurntSushi/ripgrep'])
  expect(addressed.ignored).toEqual([])
  // The other words still narrow the search
  expect((await common.search('ripgrep sharkdp')).items.map(item => item.display)).toEqual([
    'github.com/sharkdp/bat',
    'github.com/sharkdp/fd',
  ])
})

test('small files give the same results as large ones', async () => {
  const small = buildFiles(undefined, { chunkBytes: 1, keysPerShard: 1 })
  const meta = JSON.parse(small.get('meta.json') ?? '') as IndexMeta
  expect(meta.chunks).toEqual(Array.from({ length: 12 }, () => 1))
  // A file for each address and each name
  expect(meta.keyShards).toBeGreaterThan(12)
  const split = await SearchIndex.open(loaderOf(small))
  const queries = ['ri', 'BurntSushi/ripgrep', 'sqlite.org', 'fd', 'bat', '機械学習', 'nothing']
  for (const [found, expected] of await compared(split, queries)) expect(found).toEqual(expected)
})

test('split files of tokens give the same results, but complete only longer prefixes', async () => {
  const split = await SearchIndex.open(loaderOf(buildFiles(undefined, { termBytes: 1 })))
  // `ripgrep` and `rich` no longer share a file
  expect(split.meta.splitTerms).toContain('ri')
  expect(split.meta.termShards).toEqual(expect.arrayContaining(['rip', 'ric']))
  expect(split.meta.termShards).not.toContain('ri')
  const queries = ['ripgrep', 'rip', 'BurntSushi/ripgrep', 'sharkdp fd', '機械学習', 'ric ']
  for (const [found, expected] of await compared(split, queries)) expect(found).toEqual(expected)
  // The words that start with `ri` are in more files than a search should read
  expect((await index.search('ri')).total).toBe(4)
  expect((await split.search('ri')).total).toBe(0)
})

test('a file that is gone fails the search, and is asked for again by the next', async () => {
  const flaky = new Map(buildFiles())
  const lists = flaky.get('test/lists.json') ?? ''
  flaky.delete('test/lists.json')
  const opened = await SearchIndex.open(loaderOf(flaky))
  expect(opened.search('ripgrep')).rejects.toThrow('404')
  await Promise.resolve()
  flaky.set('test/lists.json', lists)
  expect((await opened.search('ripgrep')).total).toBe(3)
})

test('an index of another version is refused', () => {
  const other = new Map(buildFiles())
  other.set('meta.json', JSON.stringify({ ...index.meta, version: 0 }))
  expect(SearchIndex.open(loaderOf(other))).rejects.toThrow('version')
})
