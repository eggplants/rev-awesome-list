import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readLines } from '../scripts/lib/jsonl'

const directory = mkdtempSync(join(tmpdir(), 'rev-awesome-list-'))
afterAll(() => rmSync(directory, { recursive: true }))

const linesOf = async (content: string) => {
  const path = join(directory, 'lines.jsonl')
  await Bun.write(path, content)
  return Array.fromAsync(readLines(path))
}

test('lines end at a line feed, with or without one after the last', async () => {
  expect(await linesOf('a\nb\n')).toEqual(['a', 'b'])
  expect(await linesOf('a\n\nb')).toEqual(['a', '', 'b'])
  expect(await linesOf('')).toEqual([])
})

test('the line separators JSON leaves in a string do not end a line', async () => {
  const readmes = ['one two', 'three four', 'five\rsix', '日本語 🎉']
  const lines = await linesOf(readmes.map(readme => `${JSON.stringify({ readme })}\n`).join(''))
  expect(lines.map(line => (JSON.parse(line) as { readme: string }).readme)).toEqual(readmes)
})

test('a line longer than what is read at once comes whole', async () => {
  const long = 'é'.repeat(1_000_000)
  expect(await linesOf(`${long}\nshort\n`)).toEqual([long, 'short'])
})
