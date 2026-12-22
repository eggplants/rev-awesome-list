# <img src="./public/favicon.svg" alt="logo" width="40" align="top"> <ins>rev-awesome-list</ins>

[![CI](https://github.com/eggplants/rev-awesome-list/actions/workflows/ci.yml/badge.svg)](https://github.com/eggplants/rev-awesome-list/actions/workflows/ci.yml)

English | [日本語](./README.ja.md)

Find the awesome lists that list a repository, a site or a tool

- Site: <https://egpl.dev/rev-awesome-list/>

## Search

| Query                                      | Finds                                                             |
| ------------------------------------------ | ----------------------------------------------------------------- |
| `BurntSushi/ripgrep`                       | The lists that link to the repository, or to a page of it         |
| `https://www.sqlite.org/`, `docs.rs/regex` | The lists that link to the address                                |
| `neovim plugin`                            | What the lists link to with every word in its name or its address |

Exact matches come first, then what is in the most lists. Each list comes with its stars, the heading the link is under and what the list says about it. The last word of a query may be unfinished.

The query is in the address of the page: <https://egpl.dev/rev-awesome-list/?q=BurntSushi/ripgrep>.

## How it works

Every night, GitHub Actions:

1. downloads the README of every awesome list (`scripts/crawl.ts`): the repositories with the topic `awesome`, `awesome-list` or `awesome-lists` and 50 stars or more, and those [sindresorhus/awesome](https://github.com/sindresorhus/awesome) links to. About 5,400 lists;
2. reads the links of each README and turns them around, into the lists that link to each thing (`scripts/build-index.ts`). About 840,000 things, written as 18,000 small JSON files (260 MB);
3. deploys the page and these files to GitHub Pages.

There is no server. A search downloads only the files that hold its words and its results, each 150 KB or less.

GitHub's own search cannot answer this: code search cannot be limited to awesome lists, and `in:readme` of repository search misses most of them.

### Limits

- Only the README of a list is read, not the other files it may keep its entries in.
- Lists are found by their topics. A list without them is found only if sindresorhus/awesome links to it.
- A repository on GitHub is one item, whatever page of it is linked. Other addresses are compared as written: `sqlite.org` and `sqlite.org/index.html` are two items.
- Words are looked for in names and addresses, not in the descriptions.

## Development

Requires [mise](https://mise.jdx.dev/).

```sh
mise install
mise run install
mise run data:crawl  # Download the lists into .data/, with the token of gh (about 7 minutes)
mise run data:build  # Build the index in public/data/
mise run dev         # http://localhost:4321/rev-awesome-list/
```

`mise run data:crawl --min-stars 20000` downloads about 700 lists in under a minute.

## Deployment

```bash
$EDITOR gh-infra.yaml # metadata, and variables[name=DEPLOY_REPOSITORY].value
gh infra apply

# Let GitHub Actions deploy to GitHub Pages
gh api -X POST repos/{owner}/{repo}/pages -f build_type=workflow
```

A push to `master` then crawls and deploys, and so does every night. The site is built for the address GitHub Pages gives the repository, custom domains included.

GitHub stops the nightly run of a repository in which nothing has happened for 60 days. Merging Dependabot's monthly pull requests keeps it going.

## License

[MIT](./LICENSE)

The lists, and what they say about what they list, belong to their authors.
