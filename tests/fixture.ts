import { IndexBuilder, type BuildOptions, type CrawledList } from '../scripts/lib/index-builder'
import type { Loader } from '../src/lib/search'

const list = (fullName: string, stars: number, readme: string, archived = false): CrawledList => ({
  fullName,
  stars,
  archived,
  readme,
})

/** Three lists, added in another order than that of their stars. */
const LISTS: CrawledList[] = [
  list(
    'alice/awesome-shell',
    300,
    `# Awesome Shell

## Search

- [ripgrep](https://github.com/BurntSushi/ripgrep) - Fast grep.
- [fd](https://github.com/sharkdp/fd) - Simple find.
- [ripgrep-all](https://github.com/phiresky/ripgrep-all) - ripgrep, also in PDFs.
- [bat](https://github.com/sharkdp/bat) - A cat clone.

## Other (new!)

- [ripgrep guide](https://github.com/BurntSushi/ripgrep/blob/master/GUIDE.md) - The same repository again.
- [SQLite](http://www.sqlite.org/) - A database.
- [Old](http://old.example/page) - Never moved to https.
- [Bat tools](https://example.com/bat-tools) - In more lists than bat, but not called bat.
- [Contributing](https://github.com/alice/awesome-shell/blob/main/contributing.md)
`,
  ),
  list(
    'bob/awesome-rust',
    900,
    `# Awesome Rust

## Applications

* [BurntSushi/ripgrep](https://github.com/burntsushi/ripgrep) — recursively search directories
* [sharkdp/fd](https://github.com/sharkdp/fd) [[website](https://example.org/fd)]
* [regex](https://docs.rs/regex)
* [Rust 機械学習入門](https://example.jp/ml)
* [Bat tools](https://example.com/bat-tools)
`,
    true,
  ),
  list(
    'carol/awesome-cli',
    50,
    `Tools
=====

- [ripgrep](https://github.com/BurntSushi/ripgrep/) - grep, but fast
- [Website](https://ripgrep.dev) - Named by a later link.
- [ripgrep site](https://ripgrep.dev)
- [SQLite](https://sqlite.org) - Small. Fast. Reliable.
- [Rich](https://github.com/Textualize/rich) - Rich text in the terminal.
- [bat config](https://github.com/sharkdp/bat/blob/master/doc/config.md)
- [Bat tools](https://example.com/bat-tools)
`,
  ),
]

const BUILD = { build: 'test', generatedAt: '2026-12-22T00:00:00.000Z' }

/** The files of the index of `lists`, by their paths. */
export function buildFiles(
  lists: readonly CrawledList[] = LISTS,
  options: Partial<BuildOptions> = {},
): Map<string, string> {
  const builder = new IndexBuilder()
  for (const crawled of lists) builder.add(crawled)
  return new Map(builder.files({ ...BUILD, ...options }))
}

/** Reads the files as the search page fetches them. */
export function loaderOf(files: ReadonlyMap<string, string>): Loader {
  return path => {
    const content = files.get(path)
    return content === undefined
      ? Promise.reject(new Error(`${path}: 404`))
      : Promise.resolve(JSON.parse(content))
  }
}
