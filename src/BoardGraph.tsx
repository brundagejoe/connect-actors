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

/** Ornament colors for people; the dealt actors are always red. */
const ORNAMENTS = ['green', 'gold', 'blue', 'purple', 'silver'] as const
const BAUBLES: Record<string, [string, string, string]> = {
  red: ['#ff8a8a', '#d42426', '#7d0a12'],
  green: ['#8be0a4', '#1f9a52', '#0c4d27'],
  gold: ['#fff1b8', '#f2c14e', '#a87410'],
  blue: ['#b5d4ff', '#3d7be0', '#173d80'],
  purple: ['#e2c2ff', '#8c4fd1', '#45207a'],
  silver: ['#ffffff', '#c3ccd6', '#6d7a88'],
}

function ornamentColor(id: NodeId): string {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return ORNAMENTS[Math.abs(h) % ORNAMENTS.length]
}

/** A glass bauble: shiny ball, gold cap, little hook. */
function ornament(p: Point, r: number, color: string) {
  return (
    <>
      <circle cx={p.x} cy={p.y - r - 4.5} r={2.2} fill="none" stroke="#a87410" stroke-width={1.2} />
      <rect x={p.x - r * 0.32} y={p.y - r - 3} width={r * 0.64} height={4} rx={1} fill="#f2c14e" stroke="#a87410" stroke-width={0.6} />
      <circle cx={p.x} cy={p.y} r={r} fill={`url(#bauble-${color})`} stroke="#3a1a0a" stroke-opacity={0.35} stroke-width={1} />
      {r > 12 && (
        <path d={`M${p.x - r} ${p.y} Q${p.x} ${p.y + r * 0.45} ${p.x + r} ${p.y}`}
          stroke="#f2c14e" stroke-width={2.2} fill="none" stroke-dasharray="1 3" stroke-linecap="round" />
      )}
      <ellipse cx={p.x - r * 0.38} cy={p.y - r * 0.4} rx={r * 0.22} ry={r * 0.14} fill="#fff" opacity={0.75}
        transform={`rotate(-35 ${p.x - r * 0.38} ${p.y - r * 0.4})`} />
    </>
  )
}

/** A wrapped present with a ribbon and bow. */
function present(p: Point, tv: boolean) {
  const box = tv ? '#2f6fd0' : '#d42426'
  const ribbon = tv ? '#ffffff' : '#f2c14e'
  return (
    <>
      <rect x={p.x - 9} y={p.y - 8} width={18} height={17} rx={2} fill={box} stroke="#3a1a0a" stroke-opacity={0.4} stroke-width={1} />
      <rect x={p.x - 1.75} y={p.y - 8} width={3.5} height={17} fill={ribbon} />
      <rect x={p.x - 9} y={p.y - 1.25} width={18} height={3.5} fill={ribbon} />
      <ellipse cx={p.x - 4} cy={p.y - 10.5} rx={4} ry={2.6} fill="none" stroke={ribbon} stroke-width={2}
        transform={`rotate(-20 ${p.x - 4} ${p.y - 10.5})`} />
      <ellipse cx={p.x + 4} cy={p.y - 10.5} rx={4} ry={2.6} fill="none" stroke={ribbon} stroke-width={2}
        transform={`rotate(20 ${p.x + 4} ${p.y - 10.5})`} />
      <circle cx={p.x} cy={p.y - 9} r={1.8} fill={ribbon} />
    </>
  )
}

/** The tree-topper star, for the person everyone connects through. */
function star(p: Point, r: number) {
  const pts: string[] = []
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const rr = i % 2 ? r * 0.45 : r
    pts.push(`${(p.x + rr * Math.cos(a)).toFixed(1)},${(p.y + rr * Math.sin(a)).toFixed(1)}`)
  }
  return (
    <>
      <circle cx={p.x} cy={p.y} r={r * 1.3} fill="url(#star-glow)" />
      <polygon points={pts.join(' ')} fill="#f2c14e" stroke="#a87410" stroke-width={1.2} stroke-linejoin="round" />
    </>
  )
}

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
    if (c) l.pin(c, { x: along / 2, y: Math.max(30, Math.min(48, across * 0.13)) })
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
      if (id === a) return { x: p.x, y: p.y - 30, anchor: 'middle' as const }
      if (id === b) return { x: p.x + 22, y: p.y + 5, anchor: 'start' as const } // clear of the legend
      // Names sit on whichever side of the centre line has more room.
      const right = p.x <= W / 2
      return { x: p.x + (right ? 14 : -14), y: p.y + 4, anchor: right ? ('start' as const) : ('end' as const) }
    }
    // Actors sit near the edges: label above the dot (clear of the chain), growing inward.
    if (id === a) return { x: p.x - 14, y: p.y - 30, anchor: 'start' as const }
    if (id === b) return { x: p.x + 14, y: p.y - 30, anchor: 'end' as const }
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
        <defs>
          {Object.entries(BAUBLES).map(([name, [light, mid, dark]]) => (
            <radialGradient id={`bauble-${name}`} cx="35%" cy="30%" r="75%">
              <stop offset="0%" stop-color={light} />
              <stop offset="45%" stop-color={mid} />
              <stop offset="100%" stop-color={dark} />
            </radialGradient>
          ))}
          <radialGradient id="star-glow">
            <stop offset="0%" stop-color="#fff3b0" stop-opacity="0.9" />
            <stop offset="100%" stop-color="#fff3b0" stop-opacity="0" />
          </radialGradient>
        </defs>
        {edges.map(([x, y]) => {
          const p = pos(x)
          const q = pos(y)
          const job = describeEdge(g, x, y)
          const hot = onPath.has([x, y].sort().join('|'))
          return (
            <g key={`${x}|${y}`}>
              {hot ? (
                <>
                  <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="#d42426" stroke-width={6} stroke-linecap="round" />
                  <line class="candy-cane" x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="#fff" stroke-width={6}
                    stroke-dasharray="5 6" />
                </>
              ) : (
                <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="var(--garland)" stroke-width={1.75}
                  stroke-dasharray="6 3" />
              )}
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
              {n.kind === 'title' ? present(p, n.type === 'tv')
                : isHub ? star(p, 17)
                : end ? ornament(p, 14, 'red')
                : ornament(p, 9, ornamentColor(id))}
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
