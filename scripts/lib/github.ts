/* oxlint-disable no-await-in-loop -- a request is retried after the one before it has failed */
/**
 * The two GitHub APIs the crawl uses: GraphQL, for many repositories and
 * their READMEs in one request, and the REST README endpoint for the few
 * READMEs GraphQL cannot give.
 */

const API = 'https://api.github.com'
/** GitHub refuses requests without one. */
const USER_AGENT = 'rev-awesome-list'
const MAX_ATTEMPTS = 6
const REQUEST_TIMEOUT_MS = 60_000
/** Waiting for the hourly rate limit beats failing a nightly run, up to a point. */
const MAX_WAIT_MS = 65 * 60_000

interface GraphqlError {
  type?: string
  path?: (string | number)[]
  message: string
}

export interface GraphqlResponse<T> {
  /** Present with `errors` too: one missing repository does not fail the others. */
  data?: T | null
  errors?: GraphqlError[]
}

interface RequestOptions {
  method?: string
  headers?: Record<string, string>
  body?: string
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** How long GitHub asks to wait before the next request, if it says. */
function requestedWait(response: Response): number | undefined {
  const retryAfter = Number(response.headers.get('retry-after'))
  if (retryAfter > 0) return retryAfter * 1000
  if (response.headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(response.headers.get('x-ratelimit-reset'))
    if (reset > 0) return Math.max(reset * 1000 - Date.now(), 0) + 1000
  }
  return undefined
}

export class GitHub {
  /** Requests sent, retries included. */
  requests = 0
  readonly #token: string

  constructor(token: string) {
    this.#token = token
  }

  /** Sends a request until it is answered: with success, or with a 404. */
  async #fetch(url: string, init: RequestOptions): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
      this.requests++
      let problem: string
      let wait: number | undefined
      try {
        const response = await fetch(url, {
          ...init,
          headers: {
            ...init.headers,
            authorization: `Bearer ${this.#token}`,
            'user-agent': USER_AGENT,
            'x-github-api-version': '2022-11-28',
          },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        })
        if (response.ok || response.status === 404) return response
        wait = requestedWait(response)
        problem = `${response.status} ${(await response.text()).slice(0, 200)}`
        // 403 and 429 are rate limits when they say how long to wait
        const retriable = response.status >= 500 || wait !== undefined
        if (!retriable) throw new Error(`${url}: ${problem}`, { cause: 'fatal' })
      } catch (error) {
        if (error instanceof Error && error.cause === 'fatal') throw error
        problem = String(error)
      }
      wait ??= Math.min(2 ** attempt * 1000, 60_000)
      if (attempt >= MAX_ATTEMPTS || wait > MAX_WAIT_MS) {
        throw new Error(`${url}: gave up after ${attempt} attempts: ${problem}`)
      }
      console.error(`retrying in ${Math.round(wait / 1000)} s: ${problem}`)
      await sleep(wait)
    }
  }

  async graphql<T>(
    query: string,
    variables: Record<string, unknown> = {},
  ): Promise<GraphqlResponse<T>> {
    for (let attempt = 1; ; attempt++) {
      const response = await this.#fetch(`${API}/graphql`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query, variables }),
      })
      // The shape is the query's: GraphQL answers with the fields it was asked for
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const body = (await response.json()) as GraphqlResponse<T>
      const limited = body.errors?.some(error => error.type === 'RATE_LIMITED') ?? false
      if (!limited) return body
      // The GraphQL rate limit is answered with 200 and an error
      const wait = requestedWait(response) ?? 60_000
      if (attempt >= MAX_ATTEMPTS || wait > MAX_WAIT_MS) throw new Error('GraphQL rate limit')
      console.error(`rate limited: waiting ${Math.round(wait / 1000)} s`)
      await sleep(wait)
    }
  }

  /** The README of a repository, whatever it is called, or nothing if it has none. */
  async readme(fullName: string): Promise<string | undefined> {
    const response = await this.#fetch(`${API}/repos/${fullName}/readme`, {
      headers: { accept: 'application/vnd.github.raw+json' },
    })
    return response.status === 404 ? undefined : await response.text()
  }
}
