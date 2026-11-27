import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ForceLayout } from './layout.ts'

test('chain between pinned ends settles, stays in bounds, and spreads out', () => {
  const L = new ForceLayout({ width: 600, height: 300 })
  L.pin('a', { x: 50, y: 150 })
  L.pin('b', { x: 550, y: 150 })
  const ids = ['a', 'm1', 'm2', 'm3', 'b']
  const edges: [string, string][] = [['a', 'm1'], ['m1', 'm2'], ['m2', 'm3'], ['m3', 'b']]
  L.setGraph(ids, edges)
  for (let i = 0; i < 500 && !L.settled; i++) L.tick()
  assert.ok(L.settled)
  assert.deepEqual(L.position('a'), { x: 50, y: 150, vx: 0, vy: 0, pinned: true })
  const xs = ['m1', 'm2', 'm3'].map((id) => L.position(id)!.x)
  // Chain should be ordered left-to-right between the pinned ends.
  assert.ok(xs[0] < xs[1] && xs[1] < xs[2], `not ordered: ${xs}`)
  for (const id of ids) {
    const p = L.position(id)!
    assert.ok(p.x >= 30 && p.x <= 570 && p.y >= 30 && p.y <= 270)
  }
})

test('adding a node reheats; removing ids drops them', () => {
  const L = new ForceLayout({ width: 600, height: 300 })
  L.setGraph(['x'], [])
  L.alpha = 0
  L.setGraph(['x', 'y'], [['x', 'y']])
  assert.equal(L.alpha, 1)
  L.setGraph(['y'], [])
  assert.equal(L.position('x'), undefined)
})
