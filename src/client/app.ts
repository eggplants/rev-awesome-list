/**
 * The search page. `index.astro` has the form and the empty list of results;
 * this fills the list as the query is typed, and keeps the query in the URL.
 */
import { SearchIndex, type FoundItem, type FoundList, type SearchResult } from '../lib/search'

const PAGE_SIZE = 20
/** How many lists of an item are shown before the rest are folded away. */
const LISTS_SHOWN = 5
/** How long typing must pause before a search starts. */
const TYPING_PAUSE_MS = 200

const number = new Intl.NumberFormat('en')
const plural = (count: number, noun: string) =>
  `${number.format(count)} ${noun}${count === 1 ? '' : 's'}`

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id)
  if (!(found instanceof type)) throw new Error(`#${id} is missing`)
  return found
}

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value)
  node.append(...children)
  return node
}

function listRow(list: FoundList, item: FoundItem): HTMLLIElement {
  const row = h(
    'li',
    {},
    h('a', { href: list.url, class: 'list-name' }, list.name),
    h(
      'span',
      { class: 'stars' },
      h('span', { 'aria-hidden': 'true' }, '★'),
      ` ${number.format(list.stars)}`,
      h('span', { class: 'visually-hidden' }, ' stars'),
    ),
  )
  if (list.archived) row.append(h('span', { class: 'chip' }, 'archived'))
  if (list.section !== '') row.append(h('span', { class: 'section' }, list.section))
  if (list.context !== '') row.append(h('p', { class: 'context' }, list.context))
  // The list links to a page of the repository, not to the repository itself
  if (list.link !== item.url) {
    row.append(
      h('p', { class: 'context' }, h('a', { href: list.link }, list.link.slice(item.url.length))),
    )
  }
  return row
}

function itemRow(item: FoundItem): HTMLLIElement {
  const row = h(
    'li',
    { class: 'item' },
    h('h2', {}, h('a', { href: item.url }, item.title === '' ? item.display : item.title)),
    h(
      'p',
      { class: 'address' },
      h('span', {}, item.display),
      ` · in ${plural(item.lists.length, 'list')}`,
    ),
    h(
      'ul',
      { class: 'lists' },
      ...item.lists.slice(0, LISTS_SHOWN).map(list => listRow(list, item)),
    ),
  )
  const rest = item.lists.slice(LISTS_SHOWN)
  if (rest.length > 0) {
    // Folded with <details>, the rest is still found by the browser's own search
    row.append(
      h(
        'details',
        {},
        h('summary', {}, plural(rest.length, 'more list')),
        h('ul', { class: 'lists' }, ...rest.map(list => listRow(list, item))),
      ),
    )
  }
  return row
}

/** The address of this page with `query` as its search. */
function address(query: string): URL {
  const url = new URL(location.href)
  if (query.trim() === '') url.searchParams.delete('q')
  else url.searchParams.set('q', query)
  return url
}

export function start(): void {
  const form = element('search-form', HTMLFormElement)
  const input = element('q', HTMLInputElement)
  const status = element('status', HTMLParagraphElement)
  const results = element('results', HTMLOListElement)
  const more = element('more', HTMLButtonElement)
  const stats = element('stats', HTMLParagraphElement)

  const data = new URL(`${import.meta.env.BASE_URL.replace(/\/$/, '')}/data/`, location.origin)
  const load = async (path: string): Promise<unknown> => {
    // meta.json names the build to read: it is asked for anew, the rest never changes
    const response = await fetch(new URL(path, data), {
      cache: path === 'meta.json' ? 'no-cache' : 'default',
    })
    if (!response.ok) throw new Error(`${path}: ${response.status}`)
    return response.json()
  }

  let opening: Promise<SearchIndex> | undefined
  const open = () => {
    opening ??= SearchIndex.open(load).then(index => {
      const { counts, generatedAt } = index.meta
      const day = generatedAt.slice(0, 10)
      stats.replaceChildren(
        `${plural(counts.lists, 'list')} · ${plural(counts.items, 'item')} · `,
        `${plural(counts.links, 'link')} · crawled `,
        h('time', { datetime: generatedAt }, day),
      )
      return index
    })
    return opening
  }

  /** Searches, and once more with a newly read index if a file is gone: a new build replaced it. */
  const search = async (query: string, offset: number): Promise<SearchResult> => {
    try {
      return await (await open()).search(query, { offset, limit: PAGE_SIZE })
    } catch {
      opening = undefined
      return (await open()).search(query, { offset, limit: PAGE_SIZE })
    }
  }

  /** The query shown, and how many of its items. */
  let shown = { query: '', count: 0 }
  /** Counts the searches, so that the answer to an earlier one is dropped. */
  let latest = 0

  const show = async (query: string, offset = 0): Promise<void> => {
    const run = ++latest
    const text = query.trim()
    if (text === '') {
      shown = { query: '', count: 0 }
      results.replaceChildren()
      status.textContent = ''
      more.hidden = true
      return
    }
    // Not announced: only the outcome is worth interrupting for
    results.setAttribute('aria-busy', 'true')
    try {
      const result = await search(query, offset)
      if (run !== latest) return
      const rows = result.items.map(itemRow)
      if (offset === 0) results.replaceChildren(...rows)
      else results.append(...rows)
      shown = { query, count: offset + result.items.length }
      more.hidden = shown.count >= result.total
      const ignored =
        result.ignored.length === 0
          ? ''
          : ` Too common to search for: ${result.ignored.join(', ')}.`
      status.textContent =
        result.total === 0
          ? `No list links to anything like “${text}”.${ignored}`
          : `${plural(result.total, 'item')} found: exact matches, then those in the most lists.${ignored}`
      // Following the keyboard into the items a press of the button added
      if (offset > 0) rows[0]?.querySelector('a')?.focus()
    } catch (error) {
      if (run !== latest) return
      console.error(error)
      status.textContent = 'The index could not be read. Try again in a moment.'
    } finally {
      if (run === latest) results.removeAttribute('aria-busy')
    }
  }

  let typing: ReturnType<typeof setTimeout> | undefined
  input.addEventListener('input', () => {
    clearTimeout(typing)
    typing = setTimeout(() => {
      // Each keystroke is not a page to go back to
      history.replaceState(null, '', address(input.value))
      void show(input.value)
    }, TYPING_PAUSE_MS)
  })
  form.addEventListener('submit', event => {
    event.preventDefault()
    clearTimeout(typing)
    if (address(input.value).href !== location.href) {
      history.pushState(null, '', address(input.value))
    }
    void show(input.value)
  })
  more.addEventListener('click', () => void show(shown.query, shown.count))

  const fromAddress = () => {
    input.value = new URL(location.href).searchParams.get('q') ?? ''
    void show(input.value)
  }
  addEventListener('popstate', fromAddress)
  // The examples are links to this page with a query: no need to load it again
  document.addEventListener('click', event => {
    if (!(event.target instanceof HTMLAnchorElement) || !event.target.matches('.examples a')) return
    event.preventDefault()
    history.pushState(null, '', event.target.href)
    fromAddress()
    input.focus()
  })

  fromAddress()
  // Shows the numbers of the index, and has it ready before the first search
  open().catch((error: unknown) => {
    console.error(error)
    stats.textContent = 'The index has not been built yet.'
  })
}
