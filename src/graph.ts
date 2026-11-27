// Graph + game logic. No DOM here, so it runs under `node --test`.
import type { TitleRecord, TitleType } from './data.ts'

export type NodeId = string

export type GraphNode =
  | { id: NodeId; kind: 'person'; name: string; image?: string }
  | { id: NodeId; kind: 'title'; name: string; type: TitleType; year: number; image?: string }

export interface Edge {
  role: 'cast' | 'crew'
  job: string
}

export interface Graph {
  nodes: Map<NodeId, GraphNode>
  /** id -> (neighbor id -> credits linking them). People only link to titles and vice versa. */
  adj: Map<NodeId, Map<NodeId, Edge[]>>
}

export const personId = (name: string): NodeId => `p:${name}`
export const titleId = (title: string): NodeId => `t:${title}`

export function buildGraph(data: TitleRecord[]): Graph {
  const nodes = new Map<NodeId, GraphNode>()
  const adj = new Map<NodeId, Map<NodeId, Edge[]>>()

  const addNode = (n: GraphNode) => {
    if (!nodes.has(n.id)) {
      nodes.set(n.id, n)
      adj.set(n.id, new Map())
    }
  }
  const link = (a: NodeId, b: NodeId, edge: Edge) => {
    for (const [x, y] of [[a, b], [b, a]] as const) {
      const m = adj.get(x)!
      if (!m.has(y)) m.set(y, [])
      m.get(y)!.push(edge)
    }
  }

  for (const rec of data) {
    const tid = titleId(rec.title)
    addNode({ id: tid, kind: 'title', name: rec.title, type: rec.type, year: rec.year })
    for (const name of rec.cast) {
      addNode({ id: personId(name), kind: 'person', name })
      link(personId(name), tid, { role: 'cast', job: 'Actor' })
    }
    for (const [name, job] of rec.crew) {
      addNode({ id: personId(name), kind: 'person', name })
      link(personId(name), tid, { role: 'crew', job })
    }
  }
  return { nodes, adj }
}

export interface PathOptions {
  /** Only these nodes may be visited (start/goal must pass too). */
  nodeOk?: (id: NodeId) => boolean
  /** Only edges whose credits pass may be walked. */
  edgeOk?: (edges: Edge[]) => boolean
}

/** Breadth-first shortest path; returns node ids from start to goal, or null. */
export function shortestPath(g: Graph, start: NodeId, goal: NodeId, opts: PathOptions = {}): NodeId[] | null {
  const nodeOk = opts.nodeOk ?? (() => true)
  const edgeOk = opts.edgeOk ?? (() => true)
  const prev = new Map<NodeId, NodeId | null>([[start, null]])
  const queue: NodeId[] = [start]
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i]
    if (cur === goal) break
    for (const [nb, edges] of g.adj.get(cur)!) {
      if (prev.has(nb) || !nodeOk(nb) || !edgeOk(edges)) continue
      prev.set(nb, cur)
      queue.push(nb)
    }
  }
  if (!prev.has(goal)) return null
  const path: NodeId[] = []
  for (let n: NodeId | null = goal; n !== null; n = prev.get(n)!) path.unshift(n)
  return path
}

/** Edge filter: the person acted in the title. */
export const castOnly = (edges: Edge[]) => edges.some((e) => e.role === 'cast')

export function isActor(g: Graph, id: NodeId): boolean {
  for (const edges of g.adj.get(id)!.values()) if (castOnly(edges)) return true
  return false
}

/** Number of titles between the two ends of a path. */
export const titleHops = (path: NodeId[]) => (path.length - 1) / 2

/** Pick two actors who aren't co-stars but can be connected through actors only. */
export function pickPair(g: Graph, rand: () => number = Math.random): [NodeId, NodeId] {
  const actors = [...g.nodes.values()].filter((n) => n.kind === 'person' && isActor(g, n.id))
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

/** Search names/titles, best (earliest) match first. */
export function search(g: Graph, query: string, exclude: Set<NodeId>, limit = 8): GraphNode[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const hits: [number, GraphNode][] = []
  for (const n of g.nodes.values()) {
    if (exclude.has(n.id)) continue
    const at = n.name.toLowerCase().indexOf(q)
    if (at >= 0) hits.push([at, n])
  }
  hits.sort((x, y) => x[0] - y[0] || x[1].name.localeCompare(y[1].name))
  return hits.slice(0, limit).map(([, n]) => n)
}
