import type { Handle } from 'remix/component'
import { describeEdge } from './graph.ts'
import type { Graph, NodeId } from './graph.ts'
import { ForceLayout } from './layout.ts'

const W = 680
const H = 380

interface Props {
  g: Graph
  a: NodeId
  b: NodeId
  /** Every node on the board, including a and b. */
  board: Set<NodeId>
  /** Node ids along the winning path, highlighted when present. */
  path?: NodeId[] | null
}

const HALO = { stroke: 'white', 'stroke-width': 3, 'paint-order': 'stroke', 'stroke-linejoin': 'round' } as const

const short = (s: string, n = 22) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

/** SVG graph of the player's board, laid out with a small force simulation. */
export function BoardGraph(handle: Handle<Props>) {
  const layout = new ForceLayout({ width: W, height: H })
  layout.pin(handle.props.a, { x: 70, y: H / 2 })
  layout.pin(handle.props.b, { x: W - 70, y: H / 2 })
  let running = false

  function animate() {
    if (running) return
    running = true
    const frame = () => {
      if (handle.signal.aborted) return
      // A few ticks per frame settles faster without looking jumpy.
      for (let i = 0; i < 3; i++) layout.tick()
      handle.update()
      if (layout.settled) running = false
      else requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }

  function edgesOf(): [NodeId, NodeId][] {
    const { g, board } = handle.props
    const out: [NodeId, NodeId][] = []
    for (const id of board) {
      for (const nb of g.adj.get(id)!.keys()) {
        if (board.has(nb) && id < nb) out.push([id, nb])
      }
    }
    return out
  }

  return () => {
    const { g, a, b, board, path } = handle.props
    const edges = edgesOf()
    layout.setGraph([...board], edges)
    if (!layout.settled) handle.queueTask(animate)

    const onPath = new Set<string>()
    if (path) for (let i = 1; i < path.length; i++) onPath.add([path[i - 1], path[i]].sort().join('|'))

    return (
      <svg class="board-graph" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Your connections">
        {edges.map(([x, y]) => {
          const p = layout.position(x)!
          const q = layout.position(y)!
          const job = describeEdge(g, x, y)
          const hot = onPath.has([x, y].sort().join('|'))
          return (
            <g key={`${x}|${y}`}>
              <line x1={p.x} y1={p.y} x2={q.x} y2={q.y}
                stroke={hot ? 'green' : '#999'} stroke-width={hot ? 4 : 1.5} />
              {job !== 'Actor' && (
                <text x={(p.x + q.x) / 2} y={(p.y + q.y) / 2 - 4} font-size="10"
                  text-anchor="middle" fill="#666" {...HALO}>{job}</text>
              )}
            </g>
          )
        })}
        {[...board].map((id) => {
          const n = g.nodes.get(id)!
          const p = layout.position(id)!
          const end = id === a || id === b
          return (
            <g key={id}>
              <title>{n.name}</title>
              {n.kind === 'person' ? (
                <circle cx={p.x} cy={p.y} r={end ? 14 : 9}
                  fill={end ? '#f5c542' : '#8ab4f8'} stroke="#333" />
              ) : (
                <rect x={p.x - 9} y={p.y - 9} width={18} height={18} rx={3}
                  fill={n.type === 'tv' ? '#c5a3f5' : '#f28b82'} stroke="#333" />
              )}
              <text x={p.x} y={p.y + (end ? 30 : 24)} font-size={end ? 13 : 11}
                font-weight={end ? 'bold' : 'normal'} text-anchor="middle" {...HALO}>{short(n.name)}</text>
            </g>
          )
        })}
      </svg>
    )
  }
}
