import { expect, test } from 'bun:test'
import { extractLinks } from '../scripts/lib/markdown'

const links = (markdown: string) =>
  extractLinks(markdown).map(link => [link.href, link.text, link.context, link.section])

test('list items give their link, its text, the rest of the line and the heading', () => {
  expect(
    links(`# Awesome Shell

A curated list.

## Command-Line Productivity

- [ripgrep](https://github.com/BurntSushi/ripgrep) - A **fast** \`grep\` replacement.
* [fd](https://github.com/sharkdp/fd "A title"): find, _simplified_
1. [bat](<https://github.com/sharkdp/bat>) — \\*cat\\* with wings &amp; colors
`),
  ).toEqual([
    [
      'https://github.com/BurntSushi/ripgrep',
      'ripgrep',
      'A fast grep replacement.',
      'Command-Line Productivity',
    ],
    ['https://github.com/sharkdp/fd', 'fd', 'find, simplified', 'Command-Line Productivity'],
    [
      'https://github.com/sharkdp/bat',
      'bat',
      '*cat* with wings & colors',
      'Command-Line Productivity',
    ],
  ])
})

test('a line with several links keeps the whole line for the ones that do not start it', () => {
  expect(
    links(
      '- [Matomo](https://matomo.org) - Web analytics. ([Source Code](https://github.com/matomo-org/matomo))',
    ),
  ).toEqual([
    ['https://matomo.org', 'Matomo', 'Web analytics. (Source Code)', ''],
    [
      'https://github.com/matomo-org/matomo',
      'Source Code',
      'Matomo - Web analytics. (Source Code)',
      '',
    ],
  ])
})

test('images and badges are not links', () => {
  expect(
    links(`[![Awesome](https://awesome.re/badge.svg)](https://awesome.re)
![logo](https://example.com/logo.png)
[![Build][build-badge]][build]
<a href="https://sponsor.example"><img src="https://sponsor.example/logo.png"></a>
- [![icon](i.png) Named](https://example.com/named) - Kept, for its text

[build-badge]: https://ci.example/badge.svg
[build]: https://ci.example/build
`),
  ).toEqual([['https://example.com/named', 'Named', 'Kept, for its text', '']])
})

test('reference links are found through their definitions', () => {
  expect(
    links(`- [Full][full ref] one
- [Collapsed][] two
- [Shortcut] three
- [Undefined][nowhere] and [not a link] and [x] a task

[full ref]: https://example.com/full
[collapsed]: <https://example.com/collapsed>
[shortcut]: https://example.com/shortcut "Title"
`),
  ).toEqual([
    ['https://example.com/full', 'Full', 'one', ''],
    ['https://example.com/collapsed', 'Collapsed', 'two', ''],
    ['https://example.com/shortcut', 'Shortcut', 'three', ''],
  ])
})

test('addresses written out are links without text', () => {
  expect(
    links(`See <https://example.com/auto> and https://example.com/bare.
(Also https://en.wikipedia.org/wiki/Rust_(programming_language)), or "https://example.com/quoted"`),
  ).toEqual([
    [
      'https://example.com/auto',
      '',
      'See https://example.com/auto and https://example.com/bare.',
      '',
    ],
    [
      'https://example.com/bare',
      '',
      'See https://example.com/auto and https://example.com/bare.',
      '',
    ],
    [
      'https://en.wikipedia.org/wiki/Rust_(programming_language)',
      '',
      '(Also https://en.wikipedia.org/wiki/Rust_(programming_language)), or "https://example.com/quoted"',
      '',
    ],
  ])
})

test('HTML anchors are links when their text is on the line', () => {
  expect(
    links(`<li><a href="https://example.com/a" target="_blank"><b>Bold</b> name</a> - described</li>
<a href='https://example.com/open'>
  text on a later line
</a>
<img
  src="https://example.com/attribute.png"
/>`),
  ).toEqual([['https://example.com/a', 'Bold name', 'described', '']])
})

test('code and comments hold no links', () => {
  expect(
    links(`\`[inline](https://example.com/inline)\` and [real](https://example.com/real)

\`\`\`md
- [fenced](https://example.com/fenced)
\`\`\`

~~~
https://example.com/tilde
~~~

<!-- [commented](https://example.com/commented)
- [still commented](https://example.com/still) -->
- [after](https://example.com/after)
`),
  ).toEqual([
    ['https://example.com/real', 'real', '[inline](https://example.com/inline) and real', ''],
    ['https://example.com/after', 'after', '', ''],
  ])
})

test('headings of every kind name the section', () => {
  expect(
    links(`[top](https://example.com/top)

Setext One
==========
[a](https://example.com/a)

## ATX [Two](https://example.com/two) ##
[b](https://example.com/b)

Setext Three
------------
[c](https://example.com/c)

<h2 align="center">HTML <em>Four</em></h2>
[d](https://example.com/d)

- a list item, not a heading
---
[e](https://example.com/e)
`).map(([href, , , section]) => [href, section]),
  ).toEqual([
    ['https://example.com/top', ''],
    ['https://example.com/a', 'Setext One'],
    ['https://example.com/two', 'ATX Two'],
    ['https://example.com/b', 'ATX Two'],
    ['https://example.com/c', 'Setext Three'],
    ['https://example.com/d', 'HTML Four'],
    ['https://example.com/e', 'HTML Four'],
  ])
})

test('table rows read as their cells', () => {
  expect(
    links(`| Name | Description | Stars |
| :--- | --- | ---: |
| [tool](https://example.com/tool) | Does a thing | 1,234 |
`),
  ).toEqual([['https://example.com/tool', 'tool', 'Does a thing | 1,234', '']])
})

test('long lines and headings are cut short', () => {
  const [link] = extractLinks(
    `## ${'H'.repeat(100)}\n- [x](https://example.com) ${'d'.repeat(300)}`,
  )
  expect(link?.section).toHaveLength(80)
  expect(link?.section.endsWith('…')).toBe(true)
  expect(link?.context).toHaveLength(240)
})
