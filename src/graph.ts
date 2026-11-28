// Graph + game logic. No DOM here, so it runs under `node --test`.
import type { TitleType } from './data.ts'
import type { Dataset } from './dataset.ts'

export type NodeId = string

export type GraphNode =
  | { id: NodeId; kind: 'person'; name: string; image?: string; pop: number }
  | {
      id: NodeId; kind: 'title'; name: string; type: TitleType; year?: number; image?: string
      /** Position in the dataset; TMDB data is ordered most-voted first, so lower = better known. */
      rank: number
    }

export interface Edge {
  role: 'cast' | 'crew'
  job: string
  /** For regular cast credits: 0-based billing position on that title. */
  billing?: number
}

export interface Graph {
  nodes: Map<NodeId, GraphNode>
  /** id -> (neighbor id -> credits linking them). People only link to titles and vice versa. */
  adj: Map<NodeId, Map<NodeId, Edge[]>>
}

export const personId = (id: string): NodeId => `p:${id}`
export const titleId = (id: string): NodeId => `t:${id}`

export function buildGraph(data: Dataset): Graph {
  const nodes = new Map<NodeId, GraphNode>()
  const adj = new Map<NodeId, Map<NodeId, Edge[]>>()

  const addNode = (n: GraphNode) => {
    if (!nodes.has(n.id)) {
      nodes.set(n.id, n)
      adj.set(n.id, new Map())
    }
  }
  const addPerson = (pid: string) => {
    const p = data.people[pid]
    if (!p) throw new Error(`Dataset references unknown person ${pid}`)
    addNode({ id: personId(pid), kind: 'person', name: p.name, image: p.img, pop: p.pop ?? 0 })
    return personId(pid)
  }
  const link = (a: NodeId, b: NodeId, edge: Edge) => {
    for (const [x, y] of [[a, b], [b, a]] as const) {
      const m = adj.get(x)!
      if (!m.has(y)) m.set(y, [])
      const list = m.get(y)!
      if (!list.some((e) => e.role === edge.role && e.job === edge.job)) list.push(edge)
    }
  }

  for (const [rank, t] of data.titles.entries()) {
    const tid = titleId(t.id)
    addNode({ id: tid, kind: 'title', name: t.name, type: t.type, year: t.year, image: t.img, rank })
    t.cast.forEach((pid, billing) => link(addPerson(pid), tid, { role: 'cast', job: 'Actor', billing }))
    for (const pid of t.guests ?? []) link(addPerson(pid), tid, { role: 'cast', job: 'Guest star' })
    for (const [pid, job] of t.crew) link(addPerson(pid), tid, { role: 'crew', job })
  }
  return { nodes, adj }
}

export interface PathOptions {
  /** Only these nodes may be visited (start/goal must pass too). */
  nodeOk?: (id: NodeId) => boolean
  /** Only edges whose credits pass may be walked. */
  edgeOk?: (edges: Edge[]) => boolean
}

/**
 * Breadth-first shortest path from any of `starts` to any node passing `isGoal`.
 * Returns node ids from a start to the goal, or null.
 */
export function shortestPathFrom(
  g: Graph, starts: Iterable<NodeId>, isGoal: (id: NodeId) => boolean, opts: PathOptions = {},
): NodeId[] | null {
  const nodeOk = opts.nodeOk ?? (() => true)
  const edgeOk = opts.edgeOk ?? (() => true)
  const prev = new Map<NodeId, NodeId | null>()
  const queue: NodeId[] = []
  for (const s of starts) { prev.set(s, null); queue.push(s) }
  let found: NodeId | null = null
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i]
    if (isGoal(cur)) { found = cur; break }
    for (const [nb, edges] of g.adj.get(cur)!) {
      if (prev.has(nb) || !nodeOk(nb) || !edgeOk(edges)) continue
      prev.set(nb, cur)
      queue.push(nb)
    }
  }
  if (found === null) return null
  const path: NodeId[] = []
  for (let n: NodeId | null = found; n !== null; n = prev.get(n)!) path.unshift(n)
  return path
}

export function shortestPath(g: Graph, start: NodeId, goal: NodeId, opts: PathOptions = {}): NodeId[] | null {
  return shortestPathFrom(g, [start], (id) => id === goal, opts)
}

/** Edge filter: the person acted in the title. */
export const castOnly = (edges: Edge[]) => edges.some((e) => e.role === 'cast')

export function isActor(g: Graph, id: NodeId): boolean {
  for (const edges of g.adj.get(id)!.values()) if (castOnly(edges)) return true
  return false
}

/** How many titles this person has a regular (non-guest) acting credit on. */
export function castCredits(g: Graph, id: NodeId): number {
  let n = 0
  for (const edges of g.adj.get(id)!.values()) if (edges.some((e) => e.role === 'cast' && e.job === 'Actor')) n++
  return n
}

/** The best-known title a person is credited on (acting preferred), for disambiguation. */
export function knownFor(g: Graph, id: NodeId): GraphNode | undefined {
  let best: { node: GraphNode; score: number } | undefined
  for (const [nb, edges] of g.adj.get(id)!) {
    const t = g.nodes.get(nb)!
    if (t.kind !== 'title') continue
    const score = t.rank + (castOnly(edges) ? 0 : 1e6)
    if (!best || score < best.score) best = { node: t, score }
  }
  return best?.node
}

/** Number of titles between the two ends of a path. */
export const titleHops = (path: NodeId[]) => (path.length - 1) / 2

/** Titles where this person is billed in the top `top` cast: a "lead" credit. */
export function leadCredits(g: Graph, id: NodeId, top = 5): number {
  let n = 0
  for (const edges of g.adj.get(id)!.values()) {
    if (edges.some((e) => e.role === 'cast' && e.billing !== undefined && e.billing < top)) n++
  }
  return n
}

const pools = new WeakMap<Graph, Map<number, NodeId[]>>()

/**
 * The `poolSize` (500) actors with the most lead roles (top-5 billing): who gets dealt. Counting
 * all acting credits instead favors prolific bit-part and stunt performers, and TMDB popularity
 * tracks what's trending this week.
 */
export function actorPool(g: Graph, poolSize = 500): NodeId[] {
  let byGraph = pools.get(g)
  if (!byGraph) pools.set(g, (byGraph = new Map()))
  let pool = byGraph.get(poolSize)
  if (!pool) {
    pool = [...g.nodes.values()]
      .filter((n): n is Extract<GraphNode, { kind: 'person' }> => n.kind === 'person' && isActor(g, n.id))
      .map((n) => ({ ...n, leads: leadCredits(g, n.id), credits: castCredits(g, n.id) }))
      .sort((x, y) => y.leads - x.leads || y.credits - x.credits || y.pop - x.pop || x.id.localeCompare(y.id))
      .slice(0, poolSize)
      .map((n) => n.id)
    byGraph.set(poolSize, pool)
  }
  return pool
}

/**
 * Deal `count` (2 or 3) well-known actors from the pool (skipping `exclude`), no two of them
 * co-stars, every pair connectable through actors only.
 */
export function pickActors(
  g: Graph, count = 2, rand: () => number = Math.random, poolSize = 500, exclude: Set<NodeId> = new Set(),
): NodeId[] {
  const pool = actorPool(g, poolSize).filter((id) => !exclude.has(id))
  for (let i = 0; i < 1000; i++) {
    const picked = new Set(Array.from({ length: count }, () => pool[Math.floor(rand() * pool.length)]))
    if (picked.size < count) continue
    const ids = [...picked]
    const ok = ids.every((a, j) => ids.slice(j + 1).every((b) => {
      const p = shortestPath(g, a, b, { edgeOk: castOnly })
      return p !== null && titleHops(p) >= 2
    }))
    if (ok) return ids
  }
  throw new Error(`Could not find ${count} suitable actors`)
}

export function pickPair(g: Graph, rand: () => number = Math.random, poolSize = 500): [NodeId, NodeId] {
  return pickActors(g, 2, rand, poolSize) as [NodeId, NodeId]
}

/**
 * How a set of people is joined, as chains for display: the first runs between two of them, and
 * each later one branches from a node already shown out to someone not yet on it.
 */
export interface Connection { chains: NodeId[][] }

/** The graph as flat integer arrays, so the whole-graph searches below stay fast. */
interface Csr { ids: NodeId[]; index: Map<NodeId, number>; start: Int32Array; nbr: Int32Array; credits: Edge[][] }
const csrs = new WeakMap<Graph, Csr>()

function csr(g: Graph): Csr {
  let c = csrs.get(g)
  if (c) return c
  const ids = [...g.nodes.keys()]
  const index = new Map(ids.map((id, i) => [id, i]))
  const start = new Int32Array(ids.length + 1)
  ids.forEach((id, i) => (start[i + 1] = start[i] + g.adj.get(id)!.size))
  const nbr = new Int32Array(start[ids.length])
  const credits: Edge[][] = new Array(start[ids.length])
  ids.forEach((id, i) => {
    let k = start[i]
    for (const [nb, edges] of g.adj.get(id)!) { nbr[k] = index.get(nb)!; credits[k++] = edges }
  })
  c = { ids, index, start, nbr, credits }
  csrs.set(g, c)
  return c
}

/**
 * Unweighted shortest distances from sources that start at given distances (`init`, Infinity
 * elsewhere). `prev` walks back toward whichever source a node was reached from.
 */
function spread(c: Csr, init: Float64Array, opts: PathOptions) {
  const nodeOk = opts.nodeOk ?? (() => true)
  const edgeOk = opts.edgeOk ?? (() => true)
  const n = c.ids.length
  const dist = Float64Array.from(init)
  const prev = new Int32Array(n).fill(-1)
  const buckets: number[][] = []
  for (let i = 0; i < n; i++) if (init[i] < Infinity) (buckets[init[i]] ??= []).push(i)
  for (let d = 0; d < buckets.length; d++) {
    const bucket = buckets[d]
    if (!bucket) continue
    for (let q = 0; q < bucket.length; q++) {
      const i = bucket[q]
      if (dist[i] < d) continue // reached more cheaply since it was queued
      for (let k = c.start[i]; k < c.start[i + 1]; k++) {
        const j = c.nbr[k]
        if (d + 1 >= dist[j] || !nodeOk(c.ids[j]) || !edgeOk(c.credits[k])) continue
        dist[j] = d + 1
        prev[j] = i
        ;(buckets[d + 1] ??= []).push(j)
      }
    }
  }
  return { dist, prev }
}

function bfsFrom(c: Csr, from: number, opts: PathOptions) {
  const init = new Float64Array(c.ids.length).fill(Infinity)
  init[from] = 0
  return spread(c, init, opts)
}

/** Follow `prev` from a node back to its source. */
function walk(prev: Int32Array, from: number): number[] {
  const out: number[] = []
  for (let i = from; i !== -1; i = prev[i]) out.push(i)
  return out
}

function argmin(n: number, cost: (i: number) => number): [number, number] {
  let best = -1, bestCost = Infinity
  for (let i = 0; i < n; i++) {
    const v = cost(i)
    if (v < bestCost) { bestCost = v; best = i }
  }
  return [best, bestCost]
}

/**
 * The smallest tree joining all `people` (2 to 4 nodes), exactly. Any such tree has at most two
 * branching nodes, so:
 * - 3 people: three shortest legs out from one meeting node u.
 * - 4 people: split them into pairs {P, Q} and {R, S}; P and Q meet at u, R and S meet at v, and
 *   u and v are joined by a shortest path (u = v covers a single 4-way junction). For each of
 *   the three splits, one multi-source search finds the best v for every u at once.
 */
export function connectAll(g: Graph, people: NodeId[], opts: PathOptions = {}): Connection | null {
  const c = csr(g)
  const n = c.ids.length
  const t = people.map((id) => c.index.get(id)!)
  const from = t.map((i) => bfsFrom(c, i, opts))
  const d = (k: number, i: number) => from[k].dist[i]
  let legs: number[][]

  if (t.length === 2) {
    if (d(0, t[1]) === Infinity) return null
    legs = [walk(from[0].prev, t[1])]
  } else if (t.length === 3) {
    const [u, cost] = argmin(n, (i) => d(0, i) + d(1, i) + d(2, i))
    if (cost === Infinity) return null
    legs = from.map((f) => walk(f.prev, u))
  } else if (t.length === 4) {
    let best: { cost: number; legs: () => number[][] } | undefined
    for (const [p, q, r, s] of [[0, 1, 2, 3], [0, 2, 1, 3], [0, 3, 1, 2]]) {
      const pair = new Float64Array(n)
      for (let i = 0; i < n; i++) pair[i] = d(r, i) + d(s, i)
      const join = spread(c, pair, opts) // join.dist[u] = min over v of d(u, v) + d(r, v) + d(s, v)
      const [u, cost] = argmin(n, (i) => d(p, i) + d(q, i) + join.dist[i])
      if (cost < (best?.cost ?? Infinity)) {
        best = {
          cost,
          legs: () => {
            const uv = walk(join.prev, u)
            const v = uv[uv.length - 1]
            return [walk(from[p].prev, u), walk(from[q].prev, u), uv, walk(from[r].prev, v), walk(from[s].prev, v)]
          },
        }
      }
    }
    if (!best) return null
    legs = best.legs()
  } else {
    throw new Error('connectAll supports 2 to 4 people')
  }
  return toChains(legs.map((leg) => leg.map((i) => c.ids[i])), people)
}

/** Lay a tree (given as overlapping paths) out as display chains. */
function toChains(legs: NodeId[][], people: NodeId[]): Connection {
  const adj = new Map<NodeId, Set<NodeId>>()
  for (const leg of legs) {
    leg.forEach((id) => adj.has(id) || adj.set(id, new Set()))
    for (let i = 1; i < leg.length; i++) { adj.get(leg[i - 1])!.add(leg[i]); adj.get(leg[i])!.add(leg[i - 1]) }
  }
  /** Path within the tree from any of `starts` to `goal`. */
  const pathIn = (starts: Iterable<NodeId>, goal: NodeId): NodeId[] => {
    const prev = new Map<NodeId, NodeId | null>()
    const queue: NodeId[] = []
    for (const s of starts) { prev.set(s, null); queue.push(s) }
    for (let i = 0; i < queue.length && !prev.has(goal); i++) {
      for (const nb of adj.get(queue[i])!) if (!prev.has(nb)) { prev.set(nb, queue[i]); queue.push(nb) }
    }
    const out: NodeId[] = []
    for (let x: NodeId | null = goal; x !== null; x = prev.get(x)!) out.unshift(x)
    return out
  }
  // The longest person-to-person run is the main chain (first such pair wins ties).
  let main: NodeId[] = [people[0]]
  for (let i = 0; i < people.length; i++) {
    for (let j = i + 1; j < people.length; j++) {
      const p = pathIn([people[i]], people[j])
      if (p.length > main.length) main = p
    }
  }
  const chains = [main]
  const shown = new Set(main)
  for (const person of people) {
    if (shown.has(person)) continue
    const branch = pathIn(shown, person)
    chains.push(branch)
    branch.forEach((id) => shown.add(id))
  }
  return { chains }
}

export const connectionNodes = (c: Connection) => new Set(c.chains.flat())

/** Number of titles used to join everyone. */
export function connectionTitles(g: Graph, c: Connection): number {
  let n = 0
  for (const id of connectionNodes(c)) if (g.nodes.get(id)!.kind === 'title') n++
  return n
}

export function sameConnection(x: Connection | null, y: Connection | null): boolean {
  if (!x || !y) return false
  const a = connectionNodes(x), b = connectionNodes(y)
  return a.size === b.size && [...a].every((id) => b.has(id))
}

/** The job(s) linking a person and a title, e.g. "Director, Writer". */
export function describeEdge(g: Graph, a: NodeId, b: NodeId): string {
  const edges = g.adj.get(a)?.get(b) ?? []
  return [...new Set(edges.map((e) => e.job))].join(', ')
}

export function touchesBoard(g: Graph, id: NodeId, board: Set<NodeId>): boolean {
  for (const nb of g.adj.get(id)!.keys()) if (board.has(nb)) return true
  return false
}

/**
 * How well a name matches: 0 exact, 1 starts with the query as a whole word, 2 starts with it,
 * 3 a later word starts with it, 4 contains it anywhere; -1 no match.
 */
function matchQuality(n: string, bare: string, q: string): number {
  if (n === q || bare === q) return 0 // "matrix" matches "The Matrix" like an exact match
  const at = n.indexOf(q)
  if (at < 0) return -1
  const wordEnd = !/[a-z0-9]/.test(n[q.length] ?? ' ')
  if (at === 0) return wordEnd ? 1 : 2
  if (!/[a-z0-9]/.test(n[at - 1])) return 3
  return 4
}

/** Credits weighted so a pile of one-episode guest spots doesn't outrank a film career. */
function personWeight(g: Graph, id: NodeId): number {
  let w = 0
  for (const edges of g.adj.get(id)!.values()) w += edges.every((e) => e.job === 'Guest star') ? 0.1 : 1
  return w
}

interface SearchIndex { nodes: GraphNode[]; lower: string[]; bare: string[]; fame: Float64Array }
const indexes = new WeakMap<Graph, SearchIndex>()

/**
 * Lowercased names and a "how well known" score, computed once per graph (search runs on every
 * keystroke over ~100k names). Fame puts people and titles on one scale: the best-known titles
 * score ~3000 falling off by vote rank, and a person scores 80 per credit (~3000 for the
 * most prolific actors; guest spots count a tenth).
 */
function searchIndex(g: Graph): SearchIndex {
  let idx = indexes.get(g)
  if (idx) return idx
  const nodes = [...g.nodes.values()]
  const titles = nodes.filter((n) => n.kind === 'title').length || 1
  const lower = nodes.map((n) => n.name.toLowerCase())
  idx = {
    nodes,
    lower,
    bare: lower.map((n) => n.replace(/^(the|a|an) /, '')),
    fame: Float64Array.from(nodes, (n) =>
      n.kind === 'title' ? 3000 * (1 - n.rank / titles) : personWeight(g, n.id) * 80),
  }
  indexes.set(g, idx)
  return idx
}

/** Search names/titles: best match quality first, then better-known/more-connected. */
export function search(
  g: Graph, query: string, exclude: Set<NodeId>, limit = 8, accept: (n: GraphNode) => boolean = () => true,
): GraphNode[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const { nodes, lower, bare, fame } = searchIndex(g)
  const hits: [number, number, GraphNode][] = []
  for (let i = 0; i < nodes.length; i++) {
    if (!lower[i].includes(q) && bare[i] !== q) continue
    if (exclude.has(nodes[i].id) || !accept(nodes[i])) continue
    hits.push([matchQuality(lower[i], bare[i], q), fame[i], nodes[i]])
  }
  hits.sort((x, y) => x[0] - y[0] || y[1] - x[1] || x[2].name.localeCompare(y[2].name))
  return hits.slice(0, limit).map(([, , n]) => n)
}
