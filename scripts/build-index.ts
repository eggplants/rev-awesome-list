/**
 * Builds the search index from the crawled lists.
 *
 *   bun scripts/build-index.ts [--source .data/crawl.jsonl] [--out public/data]
 *
 * Writes the files of `src/lib/format.ts` into `--out`, in place of those of
 * an earlier build. Astro copies `public` into the site, so the search page
 * finds them at `data/`.
 */
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { paths } from '../src/lib/format'
import { IndexBuilder, type CrawledList } from './lib/index-builder'
import { readLines } from './lib/jsonl'

const { values } = parseArgs({
  options: {
    source: { type: 'string', default: '.data/crawl.jsonl' },
    out: { type: 'string', default: 'public/data' },
  },
})

/** 20261222T031500Z: sorts by time, and is a plain directory name. */
const BUILD_NAME = /^\d{8}T\d{6}Z$/

const crawledAt = statSync(values.source).mtime
const build = crawledAt.toISOString().replaceAll(/[-:]|\.\d+/g, '')
if (!BUILD_NAME.test(build)) throw new Error(`${build} is not the name of a build`)
const builder = new IndexBuilder()
let lists = 0
for await (const line of readLines(values.source)) {
  if (line === '') continue
  // The crawl wrote the line as a CrawledList
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  builder.add(JSON.parse(line) as CrawledList)
  lists++
}
if (lists === 0) throw new Error(`${values.source} has no lists`)

// Only what an earlier build wrote is removed: --out may hold other files
mkdirSync(values.out, { recursive: true })
for (const name of readdirSync(values.out)) {
  if (name === paths.meta || BUILD_NAME.test(name)) {
    rmSync(join(values.out, name), { recursive: true })
  }
}
let files = 0
let bytes = 0
const directories = new Set<string>()
for (const [path, content] of builder.files({
  build,
  generatedAt: crawledAt.toISOString(),
})) {
  const file = join(values.out, path)
  if (!directories.has(dirname(file))) {
    mkdirSync(dirname(file), { recursive: true })
    directories.add(dirname(file))
  }
  writeFileSync(file, content)
  bytes += Buffer.byteLength(content)
  files++
}
console.error(`${lists} lists: ${files} files, ${(bytes / 1e6).toFixed(1)} MB in ${values.out}`)
