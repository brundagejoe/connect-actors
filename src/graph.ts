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
    for (const pid of t.cast) link(addPerson(pid), tid, { role: 'cast', job: 'Actor' })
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

/** All nodes reachable from `start` using only nodes in `within`. */
export function component(g: Graph, start: NodeId, within: Set<NodeId>): Set<NodeId> {
  const seen = new Set([start])
  const queue = [start]
  for (let i = 0; i < queue.length; i++) {
    for (const nb of g.adj.get(queue[i])!.keys()) {
      if (within.has(nb) && !seen.has(nb)) { seen.add(nb); queue.push(nb) }
    }
  }
  return seen
}

/**
 * Hint: the next node to add, on a shortest route from what's already connected
 * to A to what's already connected to B. Null when they're already connected.
 */
export function hint(g: Graph, a: NodeId, b: NodeId, board: Set<NodeId>): NodeId | null {
  const fromA = component(g, a, board)
  if (fromA.has(b)) return null
  const toB = component(g, b, board)
  const path = shortestPathFrom(g, fromA, (id) => toB.has(id))
  return path?.find((id) => !board.has(id)) ?? null
}

/** Edge filter: the person acted in the title. */
export const castOnly = (edges: Edge[]) => edges.some((e) => e.role === 'cast')

export function isActor(g: Graph, id: NodeId): boolean {
  for (const edges of g.adj.get(id)!.values()) if (castOnly(edges)) return true
  return false
}

/** How many titles in the dataset this person acted in. */
export function castCredits(g: Graph, id: NodeId): number {
  let n = 0
  for (const edges of g.adj.get(id)!.values()) if (castOnly(edges)) n++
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

/** Deterministic PRNG so a seed (e.g. today's date) always gives the same pair. */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    h ^= h >>> 16
    return (h >>> 0) / 4294967296
  }
}

/**
 * Pick two well-known actors who aren't co-stars but can be connected through actors only.
 * Candidates are the `poolSize` actors with the most acting credits in the dataset, which is a
 * far better "recognizable" signal than TMDB popularity (that tracks what's trending this week).
 */
export function pickPair(g: Graph, rand: () => number = Math.random, poolSize = 250): [NodeId, NodeId] {
  const actors = [...g.nodes.values()]
    .filter((n): n is Extract<GraphNode, { kind: 'person' }> => n.kind === 'person' && isActor(g, n.id))
    .map((n) => ({ ...n, credits: castCredits(g, n.id) }))
    .sort((x, y) => y.credits - x.credits || y.pop - x.pop || x.id.localeCompare(y.id))
    .slice(0, poolSize)
  for (let i = 0; i < 1000; i++) {
    const a = actors[Math.floor(rand() * actors.length)]
    const b = actors[Math.floor(rand() * actors.length)]
    if (a === b) continue
    const p = shortestPath(g, a.id, b.id, { edgeOk: castOnly })
    if (p && titleHops(p) >= 2) return [a.id, b.id]
  }
  throw new Error('Could not find a suitable pair of actors')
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
function matchQuality(name: string, q: string): number {
  const n = name.toLowerCase()
  if (n === q) return 0
  const at = n.indexOf(q)
  if (at < 0) return -1
  const wordEnd = !/[a-z0-9]/.test(n[q.length] ?? ' ')
  if (at === 0) return wordEnd ? 1 : 2
  // Strip a leading article so "matrix" ranks "The Matrix" like an exact match.
  if (n.replace(/^(the|a|an) /, '') === q) return 0
  if (/\b/.test(n[at - 1] + n[at]) && !/[a-z0-9]/.test(n[at - 1])) return 3
  return 4
}

/**
 * Rough "how well known" score on one scale for people and titles: a top-ranked title
 * scores ~3000, and a person scores 80 per credit (Samuel L. Jackson ~3000).
 */
function fame(g: Graph, n: GraphNode): number {
  return n.kind === 'title' ? Math.max(0, 3000 - n.rank) : g.adj.get(n.id)!.size * 80
}

/** Search names/titles: best match quality first, then better-known/more-connected. */
export function search(g: Graph, query: string, exclude: Set<NodeId>, limit = 8): GraphNode[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const hits: [number, number, GraphNode][] = []
  for (const n of g.nodes.values()) {
    if (exclude.has(n.id)) continue
    const quality = matchQuality(n.name, q)
    if (quality >= 0) hits.push([quality, fame(g, n), n])
  }
  hits.sort((x, y) => x[0] - y[0] || y[1] - x[1] || x[2].name.localeCompare(y[2].name))
  return hits.slice(0, limit).map(([, , n]) => n)
}
