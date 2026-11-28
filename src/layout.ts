// Tiny force-directed layout: pinned endpoints, springs on edges, repulsion between nodes.
// Pure (no DOM) so it can be unit tested.

export interface Point { x: number; y: number }

interface Body extends Point { vx: number; vy: number; pinned: boolean }

export interface LayoutOptions {
  width: number
  height: number
  /** Preferred edge length. */
  linkLength?: number
}

export class ForceLayout {
  width: number
  height: number
  private linkLength: number
  private bodies = new Map<string, Body>()
  private edges: [string, string][] = []
  private pinned: string[] = []
  /** Preferred x per node, from its hop distance to each pinned actor. */
  private targetX = new Map<string, number>()
  /** Preferred y per node; only with three or more pinned actors (two sit on one line). */
  private targetY = new Map<string, number>()
  /** "Temperature": how much nodes still move. Settled below ~0.005. */
  alpha = 1

  constructor(opts: LayoutOptions) {
    this.width = opts.width
    this.height = opts.height
    this.linkLength = opts.linkLength ?? 110
  }

  /**
   * Change the canvas size (e.g. the container was resized). Positions scale with it so the
   * picture keeps its shape, then the simulation reheats a little to tidy up.
   */
  resize(width: number, height: number, linkLength = this.linkLength) {
    const sx = width / this.width, sy = height / this.height
    for (const b of this.bodies.values()) { b.x *= sx; b.y *= sy }
    this.width = width
    this.height = height
    this.linkLength = linkLength
    this.computeTargets()
    this.alpha = Math.max(this.alpha, 0.3)
  }

  get settled() { return this.alpha < 0.005 }

  position(id: string): Point | undefined { return this.bodies.get(id) }

  /** Pin a node to a fixed spot (used for the two actors). */
  pin(id: string, at: Point) {
    this.bodies.set(id, { ...at, vx: 0, vy: 0, pinned: true })
    if (!this.pinned.includes(id)) this.pinned.push(id)
  }

  private hops(from: string): Map<string, number> {
    const dist = new Map([[from, 0]])
    const queue = [from]
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i]
      for (const [a, b] of this.edges) {
        const nb = a === cur ? b : b === cur ? a : null
        if (nb && !dist.has(nb)) { dist.set(nb, dist.get(cur)! + 1); queue.push(nb) }
      }
    }
    return dist
  }

  /**
   * Nodes reachable from several actors sit between them, weighted toward the nearer ones (by
   * hop count); nodes reachable from one actor step out from it toward the middle. Keeps chains
   * flowing from actor to actor.
   */
  private computeTargets() {
    this.targetX.clear()
    this.targetY.clear()
    const pins = this.pinned.map((id) => this.bodies.get(id)!).filter(Boolean)
    if (pins.length < 2) return
    const dists = this.pinned.map((id) => this.hops(id))
    const step = this.linkLength * 0.85
    const mid = {
      x: pins.reduce((s, p) => s + p.x, 0) / pins.length,
      y: pins.reduce((s, p) => s + p.y, 0) / pins.length,
    }
    const useY = pins.length > 2
    for (const id of this.bodies.keys()) {
      if (this.pinned.includes(id)) continue
      const reach = pins.flatMap((p, i) => {
        const d = dists[i].get(id)
        return d === undefined ? [] : [{ p, d }]
      })
      if (!reach.length) continue
      let tx: number, ty: number
      if (reach.length > 1) {
        const w = reach.map(({ d }) => 1 / d)
        const sum = w.reduce((a, b) => a + b, 0)
        tx = reach.reduce((s, { p }, i) => s + p.x * w[i], 0) / sum
        ty = reach.reduce((s, { p }, i) => s + p.y * w[i], 0) / sum
      } else {
        const { p, d } = reach[0]
        const len = Math.hypot(mid.x - p.x, mid.y - p.y) || 1
        const t = Math.min(1, (d * step) / len)
        tx = p.x + (mid.x - p.x) * t
        ty = p.y + (mid.y - p.y) * t
      }
      this.targetX.set(id, tx)
      if (useY) this.targetY.set(id, ty)
    }
  }

  /**
   * Sync the node/edge set. New nodes start near the average of their already-placed
   * neighbors so the layout grows smoothly instead of jumping.
   */
  setGraph(ids: string[], edges: [string, string][]) {
    this.edges = edges
    let added = false
    for (const id of ids) {
      if (this.bodies.has(id)) continue
      const nbs = edges
        .filter(([a, b]) => a === id || b === id)
        .map(([a, b]) => this.bodies.get(a === id ? b : a))
        .filter((b): b is Body => !!b)
      const cx = nbs.length ? nbs.reduce((s, b) => s + b.x, 0) / nbs.length : this.width / 2
      const cy = nbs.length ? nbs.reduce((s, b) => s + b.y, 0) / nbs.length : this.height / 2
      this.bodies.set(id, {
        x: cx + (Math.random() - 0.5) * 40,
        y: cy + (Math.random() - 0.5) * 40,
        vx: 0, vy: 0, pinned: false,
      })
      added = true
    }
    for (const id of [...this.bodies.keys()]) if (!ids.includes(id)) this.bodies.delete(id)
    this.computeTargets()
    if (added) this.alpha = 1
  }

  tick() {
    const list = [...this.bodies.values()]
    const ids = [...this.bodies.keys()]
    const a = this.alpha

    // Repulsion between every pair (n is small, O(n^2) is fine).
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const p = list[i], q = list[j]
        let dx = q.x - p.x, dy = q.y - p.y
        let d2 = dx * dx + dy * dy
        if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1 }
        const f = (6000 * a) / d2
        const d = Math.sqrt(d2)
        p.vx -= (dx / d) * f; p.vy -= (dy / d) * f
        q.vx += (dx / d) * f; q.vy += (dy / d) * f
      }
    }

    // Springs pull linked nodes toward linkLength apart.
    for (const [ia, ib] of this.edges) {
      const p = this.bodies.get(ia), q = this.bodies.get(ib)
      if (!p || !q) continue
      const dx = q.x - p.x, dy = q.y - p.y
      const d = Math.sqrt(dx * dx + dy * dy) || 1
      const f = ((d - this.linkLength) / d) * 0.1 * a
      p.vx += dx * f; p.vy += dy * f
      q.vx -= dx * f; q.vy -= dy * f
    }

    // Pull each node toward its target x (or the center if it has none), and toward
    // the vertical middle, so the graph stays balanced around the A–B axis.
    const margin = 30
    for (const [i, b] of list.entries()) {
      const id = ids[i]
      if (b.pinned) { b.vx = b.vy = 0; continue }
      const tx = this.targetX.get(id)
      b.vx += ((tx ?? this.width / 2) - b.x) * (tx === undefined ? 0.004 : 0.03) * a
      const ty = this.targetY.get(id)
      b.vy += ((ty ?? this.height / 2) - b.y) * (ty === undefined ? 0.01 : 0.03) * a
      b.vx *= 0.6; b.vy *= 0.6
      b.x = Math.min(this.width - margin, Math.max(margin, b.x + b.vx))
      b.y = Math.min(this.height - margin, Math.max(margin, b.y + b.vy))
    }

    this.alpha *= 0.97
  }
}
