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

/**
 * Archive footage would create misleading links (the person was never there). Uncredited
 * appearances are kept: they're real (e.g. Brad Pitt's uncredited guest spot on Friends).
 */
const realRole = (character?: string) => !/archive footage/i.test(character ?? '')

interface Raw {
  title: Omit<DatasetTitle, 'cast' | 'crew' | 'guests'>
  /** Top-billed cast: always kept. */
  main: string[]
  /** Lower-billed cast / TV guest stars: kept only if the person appears in another title. */
  extra: string[]
  crew: [string, string][]
}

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

  const movies = await Promise.all(movieIds.map(async (id): Promise<Raw> => {
    const m = await api(`/movie/${id}`, { append_to_response: 'credits' })
    progress()
    const cast = (m.credits?.cast ?? []).filter((c: any) => realRole(c.character))
    const crew: [string, string][] = []
    for (const c of m.credits?.crew ?? []) {
      const job = CREW_JOBS[c.job]
      if (job && !crew.some(([pid, j]) => pid === String(c.id) && j === job)) crew.push([addPerson(c), job])
    }
    return {
      title: { id: `m${id}`, name: m.title, type: 'movie', year: year(m.release_date), img: m.poster_path ?? undefined },
      main: cast.filter((c: any) => c.order < castLimit).map(addPerson),
      extra: cast.filter((c: any) => c.order >= castLimit).map(addPerson),
      crew,
    }
  }))

  const shows = await Promise.all(tvIds.map(async (id): Promise<Raw> => {
    const s = await api(`/tv/${id}`, { append_to_response: 'aggregate_credits' })
    progress()
    const cast = (s.aggregate_credits?.cast ?? [])
      .filter((c: any) => (c.roles ?? []).some((r: any) => realRole(r.character)) || !c.roles?.length)
      .sort((x: any, y: any) => x.order - y.order)
    return {
      title: { id: `tv${id}`, name: s.name, type: 'tv', year: year(s.first_air_date), img: s.poster_path ?? undefined },
      main: cast.slice(0, castLimit).map(addPerson),
      extra: cast.slice(castLimit).map(addPerson),
      crew: (s.created_by ?? []).map((c: any) => [addPerson(c), 'Creator'] as [string, string]),
    }
  }))

  // How many titles each person is credited on (any kind of credit).
  const titleCount = new Map<string, number>()
  for (const r of [...movies, ...shows]) {
    for (const pid of new Set([...r.main, ...r.extra, ...r.crew.map(([p]) => p)])) {
      titleCount.set(pid, (titleCount.get(pid) ?? 0) + 1)
    }
  }
  const linksElsewhere = (pid: string) => (titleCount.get(pid) ?? 0) >= 2

  const titles: DatasetTitle[] = []
  for (const r of movies) {
    // Small movie roles count as ordinary acting credits.
    titles.push({ ...r.title, cast: [...r.main, ...r.extra.filter(linksElsewhere)], crew: r.crew })
  }
  for (const r of shows) {
    const guests = r.extra.filter(linksElsewhere)
    titles.push({ ...r.title, cast: r.main, crew: r.crew, ...(guests.length ? { guests } : {}) })
  }

  // Drop people who ended up with no credits at all.
  const used = new Set(titles.flatMap((t) => [...t.cast, ...(t.guests ?? []), ...t.crew.map(([p]) => p)]))
  for (const pid of Object.keys(people)) if (!used.has(pid)) delete people[pid]

  return { source: 'tmdb', generatedAt: new Date().toISOString(), people, titles }
}

/**
 * Shrink the dataset for shipping: short base-36 person ids, no title posters (unused), and
 * photos/popularity only for people with enough regular acting credits to be dealt as a
 * starting actor (everyone else only ever appears as a name).
 */
export function compactDataset(d: Dataset, minCreditsForPhoto = 5): Dataset {
  const regular = new Map<string, number>()
  for (const t of d.titles) for (const pid of t.cast) regular.set(pid, (regular.get(pid) ?? 0) + 1)

  const newId = new Map<string, string>()
  const people: Record<string, DatasetPerson> = {}
  const map = (pid: string) => {
    let id = newId.get(pid)
    if (!id) {
      id = newId.size.toString(36)
      newId.set(pid, id)
      const p = d.people[pid]
      const keepPhoto = (regular.get(pid) ?? 0) >= minCreditsForPhoto
      people[id] = keepPhoto ? { name: p.name, ...(p.img && { img: p.img }), ...(p.pop && { pop: p.pop }) } : { name: p.name }
    }
    return id
  }

  const titles = d.titles.map((t): DatasetTitle => ({
    id: t.id, name: t.name, type: t.type, ...(t.year && { year: t.year }),
    cast: t.cast.map(map),
    ...(t.guests?.length && { guests: t.guests.map(map) }),
    crew: t.crew.map(([pid, job]) => [map(pid), job]),
  }))
  return { ...d, people, titles }
}
