import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prototypeDataset } from './dataset.ts'
import {
  buildGraph, castOnly, connectAll, connectionNodes, connectionTitles, knownFor, personId as p, pickActors, pickPair, search, shortestPath, titleHops, titleId as t,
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

test('connectAll joins three actors with the smallest tree', () => {
  // All three are in Speed: one title, the third actor branches off it.
  const c = connectAll(g, [p('Keanu Reeves'), p('Sandra Bullock'), p('Dennis Hopper')])!
  assert.equal(connectionTitles(g, c), 1)
  assert.equal(c.chains.length, 2)
  assert.deepEqual(c.chains[1].length, 2)
  assert.equal(c.chains[1][0], t('Speed'))
  assert.ok(c.chains[0].includes(t('Speed')))
  // Sandra sits between Keanu and Clooney: one chain, no branch.
  const d = connectAll(g, [p('Keanu Reeves'), p('George Clooney'), p('Sandra Bullock')])!
  assert.equal(d.chains.length, 1)
  assert.equal(d.chains[0].length, 5)
  assert.ok(d.chains[0].includes(p('Sandra Bullock')))
  // Restricted to a board that can't reach Clooney: no connection.
  const board = new Set([p('Keanu Reeves'), p('George Clooney'), p('Sandra Bullock'), t('Speed')])
  assert.equal(connectAll(g, [p('Keanu Reeves'), p('George Clooney'), p('Sandra Bullock')], { nodeOk: (n) => board.has(n) }), null)
})

test('pickActors deals three distinct, non-co-star actors', () => {
  for (let i = 0; i < 20; i++) {
    const ids = pickActors(g, 3)
    assert.equal(new Set(ids).size, 3)
    for (const a of ids) for (const b of ids) {
      if (a !== b) assert.ok(titleHops(shortestPath(g, a, b, { edgeOk: castOnly })!) >= 2)
    }
  }
})

/** Smallest number of nodes in any connected subgraph containing `people` (brute force). */
function bruteMinNodes(people: string[]): number {
  // Grow connected sets from the first person, breadth-first by size; fine for tiny answers.
  let frontier = [new Set([people[0]])]
  for (let size = 1; size <= 9 && frontier.length; size++) {
    for (const set of frontier) if (people.every((x) => set.has(x))) return size
    const next = new Map<string, Set<string>>()
    for (const set of frontier) {
      for (const id of set) for (const nb of g.adj.get(id)!.keys()) {
        if (set.has(nb)) continue
        const grown = new Set(set).add(nb)
        next.set([...grown].sort().join('|'), grown)
      }
    }
    frontier = [...next.values()]
  }
  return Infinity
}

test('connectAll with a required person in the middle (3 and 4 people) is minimal', () => {
  const cases = [
    [p('Keanu Reeves'), p('George Clooney'), p('Dennis Hopper')],
    [p('Keanu Reeves'), p('George Clooney'), p('Dennis Hopper'), p('Laurence Fishburne')],
    [p('Keanu Reeves'), p('Sandra Bullock'), p('Willem Dafoe'), p('George Clooney')],
  ]
  for (const people of cases) {
    const c = connectAll(g, people)!
    const nodes = connectionNodes(c)
    for (const x of people) assert.ok(nodes.has(x), `${x} is in the tree`)
    assert.equal(nodes.size, bruteMinNodes(people), people.join())
    // Every chain after the first starts on something already shown.
    const shown = new Set(c.chains[0])
    for (const chain of c.chains.slice(1)) { assert.ok(shown.has(chain[0])); chain.forEach((id) => shown.add(id)) }
  }
})
