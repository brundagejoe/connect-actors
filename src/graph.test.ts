import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prototypeDataset } from './dataset.ts'
import {
  buildGraph, castOnly, hint, knownFor, personId as p, pickPair, search, seededRandom, shortestPath, titleHops, titleId as t,
} from './graph.ts'

const g = buildGraph(prototypeDataset())

test('whole prototype dataset is one connected component', () => {
  const ids = [...g.nodes.keys()]
  for (const id of ids) assert.ok(shortestPath(g, ids[0], id), `unreachable: ${id}`)
})

test('shortest path alternates person/title', () => {
  const path = shortestPath(g, p('Keanu Reeves'), p('George Clooney'))!
  assert.deepEqual(path, [p('Keanu Reeves'), t('Speed'), p('Sandra Bullock'), t('Gravity'), p('George Clooney')])
})

test('crew can shorten the path; actors-only path ignores crew', () => {
  // Elijah Wood -> LOTR -> Howard Shore (composer) -> The Departed -> Matt Damon
  const any = shortestPath(g, p('Elijah Wood'), p('Matt Damon'))!
  assert.equal(titleHops(any), 2)
  assert.ok(any.includes(p('Howard Shore')))
  const actors = shortestPath(g, p('Elijah Wood'), p('Matt Damon'), { edgeOk: castOnly })!
  assert.ok(titleHops(actors) > 2)
  assert.ok(!actors.includes(p('Howard Shore')))
})

test('board restriction: only connected via chosen nodes', () => {
  const board = new Set([p('Keanu Reeves'), p('George Clooney'), t('Speed')])
  assert.equal(shortestPath(g, p('Keanu Reeves'), p('George Clooney'), { nodeOk: (n) => board.has(n) }), null)
  board.add(p('Sandra Bullock')).add(t('Gravity'))
  assert.ok(shortestPath(g, p('Keanu Reeves'), p('George Clooney'), { nodeOk: (n) => board.has(n) }))
})

test('pickPair gives non-co-star actors', () => {
  for (let i = 0; i < 50; i++) {
    const [a, b] = pickPair(g)
    assert.notEqual(a, b)
    assert.ok(titleHops(shortestPath(g, a, b, { edgeOk: castOnly })!) >= 2)
  }
})

test('search ranks prefix matches first and excludes board', () => {
  const names = search(g, 'the', new Set([t('The Matrix')])).map((n) => n.name)
  assert.ok(!names.includes('The Matrix'))
  assert.ok(names[0].toLowerCase().startsWith('the'))
})

test('hint gives the next step from the A side toward the B side', () => {
  const a = p('Keanu Reeves'), b = p('George Clooney')
  const board = new Set([a, b])
  const first = hint(g, a, b, board)!
  assert.ok([t('Speed'), t('Gravity')].includes(first), first)
  // Follow hints all the way: should connect in exactly the shortest number of steps.
  let steps = 0
  for (let h = first; h; h = hint(g, a, b, board)!) { board.add(h); steps++ }
  assert.equal(steps, shortestPath(g, a, b)!.length - 2)
  assert.equal(hint(g, a, b, board), null)
})

test('seeded pairs are deterministic (daily puzzle)', () => {
  assert.deepEqual(pickPair(g, seededRandom('2026-11-27')), pickPair(g, seededRandom('2026-11-27')))
  const days = new Set(['a', 'b', 'c', 'd', 'e'].map((d) => pickPair(g, seededRandom(d)).join()))
  assert.ok(days.size > 1)
})

test('search: exact/whole-word matches beat partial ones', () => {
  assert.equal(search(g, 'se7en', new Set())[0].name, 'Se7en')
  assert.equal(search(g, 'matrix', new Set())[0].name, 'The Matrix') // leading article ignored
  const tom = search(g, 'tom', new Set()).map((n) => n.name)
  assert.equal(tom[0], 'Tom Hardy') // "Tom" as a whole first word
})

test('knownFor prefers an acting credit, then the best-ranked title', () => {
  assert.equal(knownFor(g, p('Keanu Reeves'))!.name, 'The Matrix') // first in dataset order
  assert.equal(knownFor(g, p('David Fincher'))!.name, 'Fight Club')
})
