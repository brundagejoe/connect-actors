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

/**
 * Pick two well-known actors who aren't co-stars but can be connected through actors only.
 * Candidates are the `poolSize` (500) actors with the most lead roles (top-5 billing). Counting all
 * acting credits instead favors prolific bit-part and stunt performers, and TMDB popularity
 * tracks what's trending this week.
 */
export function pickPair(g: Graph, rand: () => number = Math.random, poolSize = 500): [NodeId, NodeId] {
  const actors = [...g.nodes.values()]
    .filter((n): n is Extract<GraphNode, { kind: 'person' }> => n.kind === 'person' && isActor(g, n.id))
    .map((n) => ({ ...n, leads: leadCredits(g, n.id), credits: castCredits(g, n.id) }))
    .sort((x, y) => y.leads - x.leads || y.credits - x.credits || y.pop - x.pop || x.id.localeCompare(y.id))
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
export function search(g: Graph, query: string, exclude: Set<NodeId>, limit = 8): GraphNode[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const { nodes, lower, bare, fame } = searchIndex(g)
  const hits: [number, number, GraphNode][] = []
  for (let i = 0; i < nodes.length; i++) {
    if (!lower[i].includes(q) && bare[i] !== q) continue
    if (exclude.has(nodes[i].id)) continue
    hits.push([matchQuality(lower[i], bare[i], q), fame[i], nodes[i]])
  }
  hits.sort((x, y) => x[0] - y[0] || y[1] - x[1] || x[2].name.localeCompare(y[2].name))
  return hits.slice(0, limit).map(([, , n]) => n)
}
