import { expect, test } from 'bun:test'
import { headingAnchor, linkTarget, queryTarget, targetText } from '../src/lib/url'

test('a GitHub repository is one target, however it is linked', () => {
  const key = 'github.com/burntsushi/ripgrep'
  for (const href of [
    'https://github.com/BurntSushi/ripgrep',
    'http://www.github.com/burntsushi/RIPGREP/',
    'https://github.com/BurntSushi/ripgrep.git',
    'https://github.com/BurntSushi/ripgrep#installation',
    'https://github.com/BurntSushi/ripgrep?tab=readme-ov-file',
    '//github.com/BurntSushi/ripgrep',
  ]) {
    expect(linkTarget(href)?.key).toBe(key)
  }
  expect(linkTarget('https://github.com/BurntSushi/ripgrep')).toEqual({
    key,
    display: 'github.com/BurntSushi/ripgrep',
    suffix: '',
    insecure: false,
  })
})

test('a page of a repository is the repository, with the page as its suffix', () => {
  expect(linkTarget('https://github.com/BurntSushi/ripgrep/blob/master/GUIDE.md#basics')).toEqual({
    key: 'github.com/burntsushi/ripgrep',
    display: 'github.com/BurntSushi/ripgrep',
    suffix: '/blob/master/GUIDE.md',
    insecure: false,
  })
})

test('accounts and pages of github.com are not repositories', () => {
  expect(linkTarget('https://github.com/BurntSushi')?.key).toBe('github.com/burntsushi')
  expect(linkTarget('https://github.com/topics/Awesome')).toMatchObject({
    key: 'github.com/topics/awesome',
    suffix: '',
  })
  expect(linkTarget('https://github.com/sponsors/sindresorhus')?.suffix).toBe('')
})

test('other sites keep their path and what of the query says which page it is', () => {
  expect(linkTarget('https://www.Example.com/Docs/?utm_source=awesome&id=3&ref=list#top')).toEqual({
    key: 'example.com/Docs?id=3',
    display: 'example.com/Docs?id=3',
    suffix: '',
    insecure: false,
  })
  expect(linkTarget('http://example.com:8080/')).toMatchObject({
    key: 'example.com:8080',
    insecure: true,
  })
  expect(linkTarget('https://gitlab.com/Owner/Repo/-/tree/main')?.key).toBe(
    'gitlab.com/Owner/Repo/-/tree/main',
  )
})

test('what is not an address on the web is no target', () => {
  for (const href of [
    '#contents',
    'contributing.md',
    './docs/',
    'mailto:someone@example.com',
    'http://localhost:3000',
    'http://127.0.0.1/admin',
    'https://',
    `https://example.com/${'x'.repeat(300)}`,
  ]) {
    expect(linkTarget(href)).toBeUndefined()
  }
})

test('a query is a target when it is an address or owner/repository', () => {
  expect(queryTarget('BurntSushi/ripgrep')?.key).toBe('github.com/burntsushi/ripgrep')
  expect(queryTarget(' https://github.com/BurntSushi/ripgrep/issues ')?.key).toBe(
    'github.com/burntsushi/ripgrep',
  )
  expect(queryTarget('docs.rs/regex')?.key).toBe('docs.rs/regex')
  expect(queryTarget('www.sqlite.org')?.key).toBe('sqlite.org')
  expect(queryTarget('ripgrep')).toBeUndefined()
  expect(queryTarget('neovim plugin')).toBeUndefined()
  expect(queryTarget('')).toBeUndefined()
})

test('the text of a target leaves out what says nothing about it', () => {
  expect(targetText('github.com/burntsushi/ripgrep')).toBe('burntsushi/ripgrep')
  expect(targetText('example.com/Docs?id=3')).toBe('example.com/Docs')
  expect(targetText('github.com')).toBe('github.com')
})

test('headings get the ids GitHub gives them', () => {
  expect(headingAnchor('Command-Line Productivity')).toBe('command-line-productivity')
  expect(headingAnchor('C/C++ & Rust (new!)')).toBe('cc--rust-new')
  expect(headingAnchor('🎵 Audio (136)')).toBe('-audio-136')
  expect(headingAnchor('日本語 の資料')).toBe('日本語-の資料')
})
