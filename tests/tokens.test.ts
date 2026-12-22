import { expect, test } from 'bun:test'
import {
  isCompletable,
  isSplittable,
  keyShard,
  splitShard,
  termShard,
  tokenize,
} from '../src/lib/tokens'

test('tokens are the lowercase words of names and addresses, each once', () => {
  expect(tokenize('BurntSushi/ripgrep')).toEqual(['burntsushi', 'ripgrep'])
  expect(tokenize('nvim-telescope/telescope.nvim Telescope')).toEqual(['nvim', 'telescope'])
  expect(tokenize('docs.rs/regex_syntax')).toEqual(['docs', 'rs', 'regex', 'syntax'])
  expect(tokenize('Ｆｕｌｌ ｗｉｄｔｈ Café')).toEqual(['full', 'width', 'café'])
  expect(tokenize(' - / ')).toEqual([])
})

test('text without spaces between words becomes pairs of characters', () => {
  expect(tokenize('機械学習')).toEqual(['機械', '械学', '学習'])
  expect(tokenize('GitHubの使い方')).toEqual(['github', 'の使', '使い', 'い方'])
  expect(tokenize('猫')).toEqual(['猫'])
  // A term is found where all of its pairs are
  const document = new Set(tokenize('はじめての機械学習入門'))
  expect(tokenize('機械学習').every(pair => document.has(pair))).toBe(true)
  expect(tokenize('深層学習').every(pair => document.has(pair))).toBe(false)
})

test('runs too long to be words are left out', () => {
  expect(tokenize(`a ${'f'.repeat(33)} b`)).toEqual(['a', 'b'])
  expect(tokenize('f'.repeat(32))).toHaveLength(1)
})

const NONE = new Set<string>()

test('a token is in the file of its first two characters', () => {
  expect(termShard('ripgrep', NONE)).toBe('ri')
  expect(termShard('rip', NONE)).toBe('ri')
  expect(termShard('7zip', NONE)).toBe('7z')
  expect(termShard('c', NONE)).toBe('c')
  expect(termShard('機械', NONE)).toMatch(/^_\d+$/)
  expect(termShard('機械学', NONE)).toBe(termShard('機械', NONE))
  expect(termShard('éclair', NONE)).toMatch(/^_\d+$/)
  expect(termShard('aé', NONE)).toMatch(/^_\d+$/)
})

test('a prefix of two characters can be completed from one file', () => {
  expect(isCompletable('ri', NONE)).toBe(true)
  expect(isCompletable('r', NONE)).toBe(false)
  expect(isCompletable('機械', NONE)).toBe(true)
  for (const token of ['ripgrep', 'rich', 'ring']) {
    expect(termShard(token, NONE)).toBe(termShard('ri', NONE))
  }
})

test('a file that was split has its tokens in files named by one more character', () => {
  const split = new Set(['co', 'con'])
  expect(termShard('co', split)).toBe('co')
  expect(termShard('code', split)).toBe('cod')
  expect(termShard('con', split)).toBe('con')
  expect(termShard('config', split)).toBe('conf')
  expect(termShard('conférence', split)).toBe('conf')
  expect(termShard('coöperate', split)).toBe('co_')
  expect(termShard('conücopia', split)).toBe('con_')
  expect(termShard('cargo', split)).toBe('ca')
  // What a prefix could complete is in one file only below the files that were split
  expect(isCompletable('co', split)).toBe(false)
  expect(isCompletable('con', split)).toBe(false)
  expect(isCompletable('cod', split)).toBe(true)
  expect(isCompletable('conf', split)).toBe(true)
  expect(isCompletable('confi', split)).toBe(true)
  expect(isCompletable('coö', split)).toBe(true)
  for (const token of ['config', 'conference', 'conflict']) {
    expect(termShard(token, split)).toBe(termShard('conf', split))
  }
})

test('files are split by ASCII characters, four at most', () => {
  expect(isSplittable('co')).toBe(true)
  expect(isSplittable('con')).toBe(true)
  expect(isSplittable('conf')).toBe(false)
  expect(isSplittable('co_')).toBe(false)
  expect(isSplittable('c')).toBe(false)
  expect(isSplittable('_12')).toBe(false)
  expect(splitShard('co', 'code')).toBe('cod')
  expect(splitShard('co', 'co2')).toBe('co2')
  expect(splitShard('co', 'coöperate')).toBe('co_')
})

test('keys are spread over the key files', () => {
  const shards = new Set<number>()
  for (let i = 0; i < 1000; i++) {
    const shard = keyShard(`github.com/owner/repository-${i}`, 16)
    expect(shard).toBe(keyShard(`github.com/owner/repository-${i}`, 16))
    expect(shard).toBeGreaterThanOrEqual(0)
    expect(shard).toBeLessThan(16)
    shards.add(shard)
  }
  expect(shards.size).toBe(16)
})
