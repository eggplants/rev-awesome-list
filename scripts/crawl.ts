/* oxlint-disable no-await-in-loop -- pages follow each other, and the requests are paced on purpose */
/**
 * Downloads the awesome lists and their READMEs from GitHub.
 *
 *   GITHUB_TOKEN=... bun scripts/crawl.ts [--min-stars 50] [--out .data/crawl.jsonl]
 *
 * An awesome list is a repository with one of `TOPICS` and at least
 * `--min-stars` stars, or one that a list of `SEEDS` links to. Writes one
 * JSON object a line (`CrawledList`), in no particular order.
 *
 * A search answers with 1,000 repositories at most, so each topic is searched
 * by ranges of stars narrow enough to stay under that. The READMEs then come
 * 40 repositories a request: a nightly run costs a few hundred of the 1,000
 * requests an hour that the token of GitHub Actions is allowed.
 */
import { mkdirSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'
import { parseArgs } from 'node:util'
import { linkTarget } from '../src/lib/url'
import { GitHub } from './lib/github'
import type { CrawledList } from './lib/index-builder'
import { extractLinks } from './lib/markdown'

const TOPICS = ['awesome', 'awesome-list', 'awesome-lists']
/** Lists of awesome lists: what they link to is crawled whatever its topics and stars. */
const SEEDS = ['sindresorhus/awesome']
const SEARCH_LIMIT = 1000
const BATCH_SIZE = 40
const CONCURRENCY = 3
/** More failures than this share of the repositories fail the crawl. */
const MAX_FAILURE_RATE = 0.02
/** GraphQL names a file exactly; these are nearly every README. The REST API finds the rest. */
const README_NAMES = ['README.md', 'readme.md', 'Readme.md', 'README.MD']
const FULL_NAME = /^[\w.-]+\/[\w.-]+$/

const { values } = parseArgs({
  options: {
    'min-stars': { type: 'string', default: '50' },
    out: { type: 'string', default: '.data/crawl.jsonl' },
  },
})
const minStars = Number(values['min-stars'])
if (!Number.isInteger(minStars) || minStars < 0) throw new Error('--min-stars takes a number')
const token = process.env.GITHUB_TOKEN
if (!token) throw new Error('GITHUB_TOKEN is not set')
const github = new GitHub(token)

interface Search {
  search: {
    repositoryCount: number
    pageInfo: { hasNextPage: boolean; endCursor: string | null }
    nodes: ({ nameWithOwner?: string } | null)[]
  }
}

const SEARCH_QUERY = `
  query($q: String!, $first: Int!, $after: String) {
    search(type: REPOSITORY, query: $q, first: $first, after: $after) {
      repositoryCount
      pageInfo { hasNextPage endCursor }
      nodes { ... on Repository { nameWithOwner } }
    }
  }`

async function search(q: string, first: number, after?: string): Promise<Search['search']> {
  const { data, errors } = await github.graphql<Search>(SEARCH_QUERY, { q, first, after })
  if (!data) throw new Error(`search ${q}: ${JSON.stringify(errors)}`)
  return data.search
}

/** Searches for the repositories of `topic` with `low` to `high` stars, each matching at most `SEARCH_LIMIT`. */
async function* searches(topic: string, low: number, high?: number): AsyncGenerator<string> {
  const q = `topic:${topic} stars:${high === undefined ? `>=${low}` : `${low}..${high}`}`
  const { repositoryCount } = await search(q, 1)
  if (repositoryCount === 0) return
  if (repositoryCount <= SEARCH_LIMIT || low === high) {
    if (repositoryCount > SEARCH_LIMIT) {
      console.error(`${q}: ${repositoryCount} repositories, only ${SEARCH_LIMIT} can be read`)
    }
    yield q
    return
  }
  const middle = high === undefined ? Math.max(low * 2, 9) : Math.floor((low + high) / 2)
  yield* searches(topic, low, middle)
  yield* searches(topic, middle + 1, high)
}

/** The names of the repositories with `topic`. */
async function* repositoriesOf(topic: string): AsyncGenerator<string> {
  for await (const q of searches(topic, minStars)) {
    let after: string | undefined
    do {
      const page = await search(q, 100, after)
      for (const node of page.nodes) if (node?.nameWithOwner) yield node.nameWithOwner
      after = page.pageInfo.hasNextPage ? (page.pageInfo.endCursor ?? undefined) : undefined
    } while (after !== undefined)
  }
}

interface Blob {
  text?: string | null
  isTruncated?: boolean
}

interface Repository {
  nameWithOwner: string
  stargazerCount: number
  isArchived: boolean
  [readme: `readme${number}`]: Blob | null
}

const REPOSITORY_FRAGMENT = `
  fragment repository on Repository {
    nameWithOwner
    stargazerCount
    isArchived
    ${README_NAMES.map((name, i) => `readme${i}: object(expression: ${JSON.stringify(`HEAD:${name}`)}) { ... on Blob { text isTruncated } }`).join('\n    ')}
  }`

function repositoriesQuery(names: readonly string[]): string {
  const fields = names.map((fullName, i) => {
    const [owner, name] = fullName.split('/')
    return `r${i}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { ...repository }`
  })
  return `query {\n${fields.join('\n')}\n}\n${REPOSITORY_FRAGMENT}`
}

const lower = (name: string) => name.toLowerCase()

mkdirSync(dirname(values.out), { recursive: true })
const partial = `${values.out}.part`
const writer = Bun.file(partial).writer()
/** Lowercase names of the repositories written: two names may be one renamed repository. */
const written = new Set<string>()
const counts = { gone: 0, withoutReadme: 0, failed: 0 }

async function write(repository: Repository): Promise<void> {
  const fullName = repository.nameWithOwner
  if (written.has(lower(fullName))) return
  written.add(lower(fullName))
  const blob = README_NAMES.map((_, i) => repository[`readme${i}`]).find(found => found?.text)
  // GraphQL cuts a long file short, and knows a README by none but these names
  const readme = blob?.text && blob.isTruncated !== true ? blob.text : await github.readme(fullName)
  if (!readme) {
    counts.withoutReadme++
    return
  }
  const list: CrawledList = {
    fullName,
    stars: repository.stargazerCount,
    archived: repository.isArchived,
    readme,
  }
  await writer.write(`${JSON.stringify(list)}\n`)
}

/** Reads the repositories `names` and writes the lists. A request too large to answer is halved. */
async function crawl(names: readonly string[]): Promise<void> {
  const answer = await github
    .graphql<Record<string, Repository | null>>(repositoriesQuery(names))
    .catch((error: unknown) => {
      console.error(String(error))
      return undefined
    })
  if (!answer?.data) {
    if (names.length === 1) {
      console.error(`${names[0]}: ${JSON.stringify(answer?.errors ?? 'no answer')}`)
      counts.failed++
      return
    }
    const half = Math.ceil(names.length / 2)
    await crawl(names.slice(0, half))
    await crawl(names.slice(half))
    return
  }
  for (const [i, name] of names.entries()) {
    const repository = answer.data[`r${i}`]
    // Deleted, made private or taken down since it was listed
    if (!repository) counts.gone++
    else {
      await write(repository).catch((error: unknown) => {
        console.error(`${name}: ${String(error)}`)
        counts.failed++
      })
    }
  }
}

/** Names to crawl by their lowercase, so that each is crawled once. */
const candidates = new Map<string, string>()
const add = (name: string) => {
  if (FULL_NAME.test(name) && !candidates.has(lower(name))) candidates.set(lower(name), name)
}

for (const seed of SEEDS) {
  add(seed)
  const readme = await github.readme(seed)
  if (readme === undefined) throw new Error(`${seed} has no README`)
  for (const link of extractLinks(readme)) {
    const target = linkTarget(link.href)
    const [host, owner, name, ...rest] = target?.key.split('/') ?? []
    if (host === 'github.com' && owner && name && rest.length === 0) add(`${owner}/${name}`)
  }
}
console.error(`${candidates.size} repositories from ${SEEDS.join(', ')}`)
for (const topic of TOPICS) {
  for await (const name of repositoriesOf(topic)) add(name)
  console.error(`${candidates.size} repositories with topic:${topic} stars:>=${minStars}`)
}

const names = [...candidates.values()]
const batches = Array.from({ length: Math.ceil(names.length / BATCH_SIZE) }, (_, i) =>
  names.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE),
)
let next = 0
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let batch = batches[next++]; batch !== undefined; batch = batches[next++]) {
      await crawl(batch)
      if (next % 10 === 0)
        console.error(`${Math.min(next * BATCH_SIZE, names.length)}/${names.length}`)
    }
  }),
)
await writer.end()

console.error(
  `${written.size - counts.withoutReadme} lists, ${counts.gone} gone, ` +
    `${counts.withoutReadme} without a README, ${counts.failed} failed, ${github.requests} requests`,
)
if (counts.failed > names.length * MAX_FAILURE_RATE) {
  throw new Error(`${counts.failed} of ${names.length} repositories failed`)
}
renameSync(partial, values.out)
