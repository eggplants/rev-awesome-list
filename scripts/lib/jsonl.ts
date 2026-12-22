/**
 * The lines of a file, split at `\n` and nowhere else. `node:readline` also
 * ends a line at U+2028 and U+2029, which JSON leaves as they are inside a
 * string: a README with one would be cut in two.
 */
export async function* readLines(path: string): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  let rest = ''
  for await (const chunk of Bun.file(path).stream()) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n')
    rest = lines.pop() ?? ''
    yield* lines
  }
  rest += decoder.decode()
  if (rest !== '') yield rest
}
