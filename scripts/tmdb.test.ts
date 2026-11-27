import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildDataset, compactDataset, createTmdbClient } from './tmdb.ts'
import type { FetchJson } from './tmdb.ts'
import { buildGraph, personId, shortestPath, titleId } from '../src/graph.ts'

// Fake TMDB responses shaped like the real API.
const fake: FetchJson = async (path, params = {}) => {
  if (path === '/discover/movie') return { results: params.page === 1 ? [{ id: 1 }, { id: 2 }] : [{ id: 2 }] }
  if (path === '/discover/tv') return { results: [{ id: 10 }] }
  if (path === '/movie/1') return {
    title: 'Movie One', release_date: '1999-03-31', poster_path: '/m1.jpg',
    credits: {
      cast: [
        { id: 100, name: 'Ann Actor', profile_path: '/ann.jpg', popularity: 50.123, order: 0, character: 'Hero' },
        { id: 101, name: 'Old Clip', order: 1, character: 'Himself (archive footage)' },
        { id: 102, name: 'Way Down', order: 99, character: 'Extra' },
      ],
      crew: [
        { id: 200, name: 'Dee Rector', job: 'Director' },
        { id: 201, name: 'Pro Ducer', job: 'Producer' },
        { id: 202, name: 'Scribe', job: 'Screenplay' },
        { id: 202, name: 'Scribe', job: 'Writer' },
      ],
    },
  }
  if (path === '/movie/2') return {
    title: 'Movie Two', release_date: '', credits: {
      cast: [
        { id: 103, name: 'Bob Actor', order: 0, popularity: 5 },
        { id: 104, name: 'Guest Gal', order: 20, character: 'Waitress' }, // small role, but also guests on the show
      ],
      crew: [{ id: 200, name: 'Dee Rector', job: 'Director' }],
    },
  }
  if (path === '/tv/10') return {
    name: 'Show', first_air_date: '2008-01-20', created_by: [{ id: 300, name: 'Cree Ator' }],
    aggregate_credits: {
      cast: [
        { id: 103, name: 'Bob Actor', order: 1 },
        { id: 100, name: 'Ann Actor', order: 0 },
        { id: 104, name: 'Guest Gal', order: 40, roles: [{ character: 'Customer' }] },
        { id: 105, name: 'One Off', order: 41, roles: [{ character: 'Cop' }] },
        { id: 106, name: 'Old Clip', order: 42, roles: [{ character: 'Herself (archive footage)' }] },
      ],
    },
  }
  throw new Error('unexpected ' + path)
}

test('buildDataset maps TMDB credits into the game format', async () => {
  const d = await buildDataset(fake, { moviePages: 2, tvPages: 1, castLimit: 2 })
  assert.equal(d.source, 'tmdb')
  assert.deepEqual(d.titles.map((t) => t.id), ['m1', 'm2', 'tv10']) // deduped across pages
  const m1 = d.titles[0]
  assert.deepEqual(m1, {
    id: 'm1', name: 'Movie One', type: 'movie', year: 1999, img: '/m1.jpg',
    cast: ['100'], // archive footage dropped; 'Way Down' is low-billed and has no other credits
    crew: [['200', 'Director'], ['202', 'Writer']], // producer dropped, writer deduped
  })
  assert.equal(d.titles[1].year, undefined)
  assert.deepEqual(d.titles[1].cast, ['103', '104']) // low-billed but links elsewhere: kept
  assert.deepEqual(d.titles[2].cast, ['100', '103']) // TV main cast sorted by order
  assert.deepEqual(d.titles[2].guests, ['104']) // guest who links elsewhere kept; one-offs dropped
  assert.equal(d.people['102'], undefined) // dropped people are pruned
  assert.equal(d.people['105'], undefined)
  assert.deepEqual(d.titles[2].crew, [['300', 'Creator']])
  assert.deepEqual(d.people['100'], { name: 'Ann Actor', img: '/ann.jpg', pop: 50.1 })

  // And it builds a playable graph: Ann -> Show -> Bob
  const g = buildGraph(d)
  assert.deepEqual(shortestPath(g, personId('100'), personId('103')), [personId('100'), titleId('tv10'), personId('103')])
  assert.deepEqual(g.adj.get(personId('104'))!.get(titleId('tv10')), [{ role: 'cast', job: 'Guest star' }])
})

test('client sends bearer auth, retries 429s, and keeps the key out of errors', async () => {
  const calls: { url: string; auth?: string }[] = []
  let n = 0
  const fetchImpl = (async (url: URL, init: RequestInit) => {
    calls.push({ url: String(url), auth: (init.headers as Record<string, string>).authorization })
    n++
    if (n === 1) return new Response('', { status: 429, headers: { 'retry-after': '0' } })
    return Response.json({ ok: true })
  }) as unknown as typeof fetch
  const api = createTmdbClient({ token: 'tok', fetchImpl })
  assert.deepEqual(await api('/movie/1', { append_to_response: 'credits' }), { ok: true })
  assert.equal(calls.length, 2)
  assert.equal(calls[0].auth, 'Bearer tok')
  assert.equal(calls[0].url, 'https://api.themoviedb.org/3/movie/1?append_to_response=credits')

  const failing = createTmdbClient({
    apiKey: 'SECRET', fetchImpl: (async () => new Response('', { status: 401 })) as unknown as typeof fetch,
  })
  await assert.rejects(failing('/x'), (e: Error) => !e.message.includes('SECRET') && e.message.includes('401'))
})

test('compactDataset shortens ids, drops posters, keeps photos only for regulars', async () => {
  const d = await buildDataset(fake, { moviePages: 2, tvPages: 1, castLimit: 2 })
  const c = compactDataset(d, 2)
  assert.ok(c.titles.every((t) => t.img === undefined))
  // Ann (2 regular credits) keeps her photo; Dee Rector (crew only) is just a name.
  const byName = (n: string) => Object.values(c.people).find((p) => p.name === n)!
  assert.deepEqual(byName('Ann Actor'), { name: 'Ann Actor', img: '/ann.jpg', pop: 50.1 })
  assert.deepEqual(byName('Dee Rector'), { name: 'Dee Rector' })
  assert.ok(Object.keys(c.people).every((id) => /^[0-9a-z]+$/.test(id) && id.length <= 2))
  // Same graph shape before and after.
  const [g1, g2] = [buildGraph(d), buildGraph(c)]
  assert.equal(g1.nodes.size, g2.nodes.size)
  const edges = (g: ReturnType<typeof buildGraph>) => [...g.adj.values()].reduce((s, m) => s + m.size, 0)
  assert.equal(edges(g1), edges(g2))
})
