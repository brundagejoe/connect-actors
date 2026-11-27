import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PROTOTYPE_DATA } from './data.ts'
import {
  buildGraph, castOnly, personId as p, pickPair, search, shortestPath, titleHops, titleId as t,
} from './graph.ts'

const g = buildGraph(PROTOTYPE_DATA)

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
