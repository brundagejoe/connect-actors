// Builds the game dataset from the TMDB API. Used by scripts/build-data.ts.
import type { Dataset, DatasetPerson, DatasetTitle } from '../src/dataset.ts'

export type FetchJson = (path: string, params?: Record<string, string | number>) => Promise<any>

export interface ClientOptions {
  /** v4 "API Read Access Token" (preferred). */
  token?: string
  /** v3 "API Key" (alternative). */
  apiKey?: string
  fetchImpl?: typeof fetch
  concurrency?: number
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Minimal TMDB client: auth, a concurrency cap, and retry on 429 rate limits. */
export function createTmdbClient({ token, apiKey, fetchImpl = fetch, concurrency = 16 }: ClientOptions): FetchJson {
  if (!token && !apiKey) throw new Error('Set TMDB_TOKEN (read access token) or TMDB_API_KEY')
  let active = 0
  const waiting: (() => void)[] = []
  const acquire = async () => {
    while (active >= concurrency) await new Promise<void>((r) => waiting.push(r))
    active++
  }
  const release = () => {
    active--
    waiting.shift()?.()
  }

  return async (path, params = {}) => {
    const url = new URL(`https://api.themoviedb.org/3${path}`)
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v))
    if (!token) url.searchParams.set('api_key', apiKey!)
    const headers: Record<string, string> = { accept: 'application/json' }
    if (token) headers.authorization = `Bearer ${token}`

    for (let attempt = 0; ; attempt++) {
      await acquire()
      let res: Response
      try {
        res = await fetchImpl(url, { headers })
      } finally {
        release()
      }
      if ((res.status === 429 || res.status >= 500) && attempt < 5) {
        await sleep((Number(res.headers.get('retry-after')) || 1) * 1000 * (attempt + 1))
        continue
      }
      // Never include the URL itself: with an api_key it contains the secret.
      if (!res.ok) throw new Error(`TMDB ${res.status} ${res.statusText} for ${path}`)
      return res.json()
    }
  }
}

export interface BuildOptions {
  /** Pages of 20 from /discover/movie (most-voted first). */
  moviePages?: number
  /** Pages of 20 from /discover/tv (most-voted first). */
  tvPages?: number
  /** Top-billed cast members to keep per title. */
  castLimit?: number
  log?: (msg: string) => void
}

/** Crew jobs worth keeping (TMDB job -> label shown in the game). */
export const CREW_JOBS: Record<string, string> = {
  Director: 'Director',
  Screenplay: 'Writer',
  Writer: 'Writer',
  'Original Music Composer': 'Composer',
  'Director of Photography': 'Cinematographer',
}

const DOCUMENTARY = 99
// News, reality and talk shows: huge guest lists that make everything one hop apart.
const EXCLUDED_TV_GENRES = [10763, 10764, 10767]

const year = (date?: string) => (date ? Number(date.slice(0, 4)) || undefined : undefined)

/** Archive footage and uncredited cameos would create misleading links. */
const realRole = (character?: string) => !/archive footage|uncredited/i.test(character ?? '')

export async function buildDataset(api: FetchJson, opts: BuildOptions = {}): Promise<Dataset> {
  const { moviePages = 100, tvPages = 25, castLimit = 15, log = () => {} } = opts
  const people: Record<string, DatasetPerson> = {}
  const addPerson = (p: { id: number; name: string; profile_path?: string | null; popularity?: number }) => {
    const id = String(p.id)
    const cur = (people[id] ??= { name: p.name })
    if (p.profile_path && !cur.img) cur.img = p.profile_path
    if (p.popularity && p.popularity > (cur.pop ?? 0)) cur.pop = Math.round(p.popularity * 10) / 10
    return id
  }

  async function discover(kind: 'movie' | 'tv', pages: number): Promise<number[]> {
    const params = kind === 'movie'
      ? { without_genres: String(DOCUMENTARY) }
      : { without_genres: EXCLUDED_TV_GENRES.join('|') }
    const results = await Promise.all(
      Array.from({ length: pages }, (_, i) =>
        api(`/discover/${kind}`, { sort_by: 'vote_count.desc', include_adult: 'false', page: i + 1, ...params })),
    )
    return [...new Set(results.flatMap((r) => r.results.map((x: { id: number }) => x.id)))]
  }

  const [movieIds, tvIds] = await Promise.all([discover('movie', moviePages), discover('tv', tvPages)])
  log(`Fetching credits for ${movieIds.length} movies and ${tvIds.length} TV shows…`)

  let done = 0
  const progress = () => {
    if (++done % 250 === 0) log(`  ${done}/${movieIds.length + tvIds.length}`)
  }

  const movies = await Promise.all(movieIds.map(async (id): Promise<DatasetTitle> => {
    const m = await api(`/movie/${id}`, { append_to_response: 'credits' })
    progress()
    const cast = (m.credits?.cast ?? [])
      .filter((c: any) => c.order < castLimit && realRole(c.character))
      .map(addPerson)
    const crew: [string, string][] = []
    for (const c of m.credits?.crew ?? []) {
      const job = CREW_JOBS[c.job]
      if (job && !crew.some(([pid, j]) => pid === String(c.id) && j === job)) crew.push([addPerson(c), job])
    }
    return { id: `m${id}`, name: m.title, type: 'movie', year: year(m.release_date), img: m.poster_path ?? undefined, cast, crew }
  }))

  const shows = await Promise.all(tvIds.map(async (id): Promise<DatasetTitle> => {
    const s = await api(`/tv/${id}`, { append_to_response: 'aggregate_credits' })
    progress()
    const cast = (s.aggregate_credits?.cast ?? [])
      .slice()
      .sort((x: any, y: any) => x.order - y.order)
      .slice(0, castLimit)
      .map(addPerson)
    const crew: [string, string][] = (s.created_by ?? []).map((c: any) => [addPerson(c), 'Creator'])
    return { id: `tv${id}`, name: s.name, type: 'tv', year: year(s.first_air_date), img: s.poster_path ?? undefined, cast, crew }
  }))

  return { source: 'tmdb', generatedAt: new Date().toISOString(), people, titles: [...movies, ...shows] }
}
