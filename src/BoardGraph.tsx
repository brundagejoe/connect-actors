import { ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { describeEdge } from './graph.ts'
import type { Graph, NodeId } from './graph.ts'
import { ForceLayout } from './layout.ts'
import type { Point } from './layout.ts'

/** Preferred edge length: a 3-4 title chain should span the long axis. */
const linkFor = (along: number) => Math.max(56, Math.min(120, along / 7))

interface Props {
  g: Graph
  /** The dealt actors (2 or 3), pinned in place. */
  ends: NodeId[]
  /** Someone everyone must connect through, pinned in the middle. */
  hub?: NodeId | null
  /** Every node on the board, including the ends. */
  board: Set<NodeId>
  /** Chains of node ids that join everyone, highlighted once connected. */
  paths?: NodeId[][]
}

const HALO = { stroke: 'var(--card)', 'stroke-width': 3, 'paint-order': 'stroke', 'stroke-linejoin': 'round' } as const

const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

/**
 * SVG graph of the player's board, laid out with a small force simulation.
 *
 * The SVG is drawn 1:1 in CSS pixels at the container's real width, so text stays readable on
 * phones and the graph doesn't balloon on wide screens. The layout always runs "horizontally"
 * (actors pinned at the ends of its long axis); on narrow screens we draw it transposed, so the
 * chain flows top-to-bottom where there's room for it.
 */
export function BoardGraph(handle: Handle<Props>) {
  let W = 680 // canvas size in CSS px
  let H = 360
  let vertical = false
  let layout = makeLayout()
  let running = false

  /** Long axis (actor to actor) and cross axis of the layout space. */
  function axes() {
    return vertical ? { along: H, across: W } : { along: W, across: H }
  }

  function makeLayout() {
    const { along, across } = axes()
    const l = new ForceLayout({ width: along, height: across, linkLength: linkFor(along) })
    pinEnds(l)
    return l
  }

  function pinEnds(l: ForceLayout) {
    const { along, across } = axes()
    const [a, b, c] = handle.props.ends
    const inset = Math.min(70, along * 0.1)
    // Two actors face each other across the middle; a third sits off to the side, between them.
    const y = c ? across * 0.62 : across / 2
    l.pin(a, { x: inset, y })
    l.pin(b, { x: along - inset, y })
    if (c) l.pin(c, { x: along / 2, y: Math.max(20, Math.min(44, across * 0.12)) })
    const { hub } = handle.props
    if (hub) l.pin(hub, { x: along / 2, y: c ? across * 0.42 : across / 2 })
  }

  /** Layout coordinates -> canvas coordinates. */
  function pos(id: NodeId): Point {
    const p = layout.position(id)!
    return vertical ? { x: p.y, y: p.x } : { x: p.x, y: p.y }
  }

  function observe(svg: SVGSVGElement) {
    const fit = () => {
      const r = svg.getBoundingClientRect()
      const w = Math.round(r.width), h = Math.round(r.height)
      if (!w || !h || (w === W && h === H)) return
      const wasVertical = vertical
      W = w
      H = h
      vertical = w < h // run along whichever axis is longer
      if (vertical !== wasVertical) {
        layout = makeLayout() // orientation flipped: start fresh rather than transposing state
      } else {
        const { along, across } = axes()
        layout.resize(along, across, linkFor(along))
        pinEnds(layout)
      }
      handle.update()
      animate()
    }
    const ro = new ResizeObserver(fit)
    ro.observe(svg)
    handle.signal.addEventListener('abort', () => ro.disconnect())
    fit()
  }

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

  /** Where a node's name goes: beside it when vertical, below it when horizontal. */
  function labelFor(id: NodeId, p: Point) {
    const [a, b, c] = handle.props.ends
    if (id === c) return { x: p.x + 20, y: p.y + 5, anchor: 'start' as const }
    if (id === handle.props.hub) {
      return vertical
        ? { x: p.x + 20, y: p.y + 5, anchor: 'start' as const }
        : { x: p.x, y: p.y + 32, anchor: 'middle' as const }
    }
    if (vertical) {
      if (id === a) return { x: p.x, y: p.y - 22, anchor: 'middle' as const }
      if (id === b) return { x: p.x + 22, y: p.y + 5, anchor: 'start' as const } // clear of the legend
      // Names sit on whichever side of the centre line has more room.
      const right = p.x <= W / 2
      return { x: p.x + (right ? 14 : -14), y: p.y + 4, anchor: right ? ('start' as const) : ('end' as const) }
    }
    // Actors sit near the edges: label above the dot (clear of the chain), growing inward.
    if (id === a) return { x: p.x - 14, y: p.y - 22, anchor: 'start' as const }
    if (id === b) return { x: p.x + 14, y: p.y - 22, anchor: 'end' as const }
    // Near the sides, grow the name inward so it isn't cut off.
    if (p.x < 70) return { x: p.x - 10, y: p.y + 24, anchor: 'start' as const }
    if (p.x > W - 70) return { x: p.x + 10, y: p.y + 24, anchor: 'end' as const }
    return { x: p.x, y: p.y + 24, anchor: 'middle' as const }
  }

  return () => {
    const { g, ends, hub, board, paths = [] } = handle.props
    const edges = edgesOf()
    layout.setGraph([...board], edges)
    if (!layout.settled) handle.queueTask(animate)

    const onPath = new Set<string>()
    for (const path of paths) {
      for (let i = 1; i < path.length; i++) onPath.add([path[i - 1], path[i]].sort().join('|'))
    }

    return (
      <svg class="board-graph" viewBox={`0 0 ${W} ${H}`} mix={ref(observe)} role="img" aria-label="Your connections">
        {edges.map(([x, y]) => {
          const p = pos(x)
          const q = pos(y)
          const job = describeEdge(g, x, y)
          const hot = onPath.has([x, y].sort().join('|'))
          return (
            <g key={`${x}|${y}`}>
              <line x1={p.x} y1={p.y} x2={q.x} y2={q.y}
                stroke={hot ? 'var(--accent)' : 'var(--rule-strong)'} stroke-width={hot ? 3.5 : 1.5} />
              {job !== 'Actor' && (
                <text x={(p.x + q.x) / 2} y={(p.y + q.y) / 2 - 4} font-size="10"
                  text-anchor="middle" fill="var(--muted)" {...HALO}>{job}</text>
              )}
            </g>
          )
        })}
        {[...board].map((id) => {
          const n = g.nodes.get(id)!
          const p = pos(id)
          const isHub = id === hub
          const end = ends.includes(id) || isHub
          const l = labelFor(id, p)
          return (
            <g key={id}>
              <title>{n.name}</title>
              {n.kind === 'person' ? (
                <circle cx={p.x} cy={p.y} r={end ? 14 : 9}
                  fill={isHub ? 'var(--accent)' : end ? 'var(--end)' : 'var(--person)'} stroke="var(--ink)" stroke-width={1} />
              ) : (
                <rect x={p.x - 9} y={p.y - 9} width={18} height={18} rx={3}
                  fill={n.type === 'tv' ? 'var(--tv)' : 'var(--movie)'} stroke="var(--ink)" stroke-width={1} />
              )}
              <text x={l.x} y={l.y} text-anchor={l.anchor} font-size={end ? 13 : 11}
                font-weight={end ? 600 : 400} fill="var(--ink)" {...HALO}>
                {short(n.name, vertical ? 18 : 24)}
              </text>
            </g>
          )
        })}
      </svg>
    )
  }
}
