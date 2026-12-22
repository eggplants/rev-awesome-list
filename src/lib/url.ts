/**
 * What a link points at: two awesome lists list the same thing when their
 * links have the same key. The index builder and the search page share these
 * functions, so a query is turned into a key exactly as the links were.
 */

export interface LinkTarget {
  /** What the index is keyed by: lowercase wherever the site ignores case. */
  key: string
  /** The key as the link spelled it. `https://` before it is the address. */
  display: string
  /** For a GitHub repository, the path below it (`/tree/main/docs`), else `''`. */
  suffix: string
  /** Whether the link was `http:`. */
  insecure: boolean
}

/** First path segments of github.com that are not accounts. */
const GITHUB_PAGES = new Set([
  'about',
  'apps',
  'codespaces',
  'collections',
  'contact',
  'customer-stories',
  'enterprise',
  'events',
  'explore',
  'features',
  'issues',
  'join',
  'login',
  'marketplace',
  'mobile',
  'new',
  'notifications',
  'open-source',
  'organizations',
  'orgs',
  'pricing',
  'pulls',
  'readme',
  'resources',
  'search',
  'security',
  'settings',
  'signup',
  'site',
  'solutions',
  'sponsors',
  'team',
  'topics',
  'trending',
  'users',
])

const GITHUB_NAME = /^[\w.-]+$/
/** Query parameters that say where a visitor came from, not what the page is. */
const TRACKING = /^(?:utm_\w+|ref|ref_src|ref_url|fbclid|gclid|mc_cid|mc_eid)$/i
const IPV4 = /^\d+(?:\.\d+){3}$/
/** Longer than any address worth listing: data URLs and pasted tokens. */
const MAX_KEY_LENGTH = 300

/** The target of an absolute `http:` or `https:` link, or nothing for any other. */
export function linkTarget(href: string): LinkTarget | undefined {
  const trimmed = href.trim()
  const absolute = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed
  if (!/^https?:\/\//i.test(absolute) || !URL.canParse(absolute)) return undefined
  const url = new URL(absolute)

  const host = url.hostname.replace(/^www\./, '').replace(/\.$/, '')
  // A machine of the reader's own, as in the setup steps of a self-hosted tool
  if (!host.includes('.') || IPV4.test(host) || host.startsWith('[')) return undefined
  const origin = url.port === '' ? host : `${host}:${url.port}`
  const insecure = url.protocol === 'http:'

  const segments = url.pathname.split('/').filter(segment => segment !== '')
  if (host === 'github.com') {
    const [owner, repository] = segments
    if (
      owner !== undefined &&
      repository !== undefined &&
      !GITHUB_PAGES.has(owner.toLowerCase()) &&
      GITHUB_NAME.test(owner) &&
      GITHUB_NAME.test(repository)
    ) {
      const name = repository.replace(/\.git$/i, '')
      const display = `${origin}/${owner}/${name}`
      const rest = segments.slice(2).join('/')
      return {
        key: display.toLowerCase(),
        display,
        suffix: rest === '' ? '' : `/${rest}`,
        insecure,
      }
    }
  }

  const kept = [...url.searchParams].filter(([name]) => !TRACKING.test(name))
  const query = host === 'github.com' ? '' : new URLSearchParams(kept).toString()
  const path = segments.length === 0 ? '' : `/${segments.join('/')}`
  const display = `${origin}${path}${query === '' ? '' : `?${query}`}`
  if (display.length > MAX_KEY_LENGTH) return undefined
  // Accounts and pages of github.com are found in any case; other sites' paths may not be
  const key = host === 'github.com' ? display.toLowerCase() : display
  return { key, display, suffix: '', insecure }
}

/**
 * The target a search names, when it is one: a URL, a host with or without a
 * path, or the `owner/repository` of a GitHub repository.
 */
export function queryTarget(query: string): LinkTarget | undefined {
  const text = query.trim()
  if (text === '' || /\s/.test(text)) return undefined
  if (/^https?:\/\//i.test(text)) return linkTarget(text)
  if (/^[\w-]+\/[\w.-]+$/.test(text)) return linkTarget(`https://github.com/${text}`)
  if (/^[\w-]+(?:\.[\w-]+)+(?::\d+)?(?:[/?#].*)?$/.test(text)) return linkTarget(`https://${text}`)
  return undefined
}

/**
 * The part of a key that says what the target is, as text to search by: a
 * GitHub repository without `github.com`, which every one of them has, and no
 * query string.
 */
export function targetText(key: string): string {
  const path = key.split('?', 1)[0] ?? ''
  return path.startsWith('github.com/') ? path.slice('github.com/'.length) : path
}

/** The id GitHub gives a heading of a README, as in `#installation`. */
export function headingAnchor(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replaceAll(' ', '-')
}
