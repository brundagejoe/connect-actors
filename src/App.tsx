import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { PROTOTYPE_DATA } from './data.ts'
import {
  buildGraph, castOnly, describeEdge, pickPair, search, shortestPath, titleHops, touchesBoard,
} from './graph.ts'
import type { GraphNode, NodeId } from './graph.ts'
import { BoardGraph } from './BoardGraph.tsx'

const g = buildGraph(PROTOTYPE_DATA)
const node = (id: NodeId) => g.nodes.get(id)!

function label(n: GraphNode): string {
  if (n.kind === 'person') return n.name
  return `${n.name} (${n.year}${n.type === 'tv' ? ', TV' : ''})`
}

function kindLabel(n: GraphNode): string {
  return n.kind === 'person' ? 'person' : n.type === 'tv' ? 'TV' : 'movie'
}

/** "A —[Actor]— Title —[Director]— B" */
function pathText(path: NodeId[] | null): string {
  if (!path) return '(no path)'
  let out = label(node(path[0]))
  for (let i = 1; i < path.length; i++) {
    out += ` —[${describeEdge(g, path[i - 1], path[i])}]— ${label(node(path[i]))}`
  }
  return `${out}  (${titleHops(path)} titles)`
}

interface Game {
  /** Increments per game; used as a key so the graph layout resets on restart. */
  n: number
  a: NodeId
  b: NodeId
  board: Set<NodeId>
  added: NodeId[]
  guesses: number
  yourPath: NodeId[] | null
}

let gameCount = 0

function newGame(): Game {
  const [a, b] = pickPair(g)
  return { n: ++gameCount, a, b, board: new Set([a, b]), added: [], guesses: 0, yourPath: null }
}

export function App(handle: Handle) {
  let game = newGame()
  let message = ''

  function restart() {
    game = newGame()
    message = ''
    handle.update()
  }

  function choose(id: NodeId) {
    game.guesses++
    const n = node(id)
    if (!touchesBoard(g, id, game.board)) {
      message = `${n.name} doesn't connect to anything on the board yet.`
    } else {
      game.board.add(id)
      game.added.push(id)
      message = `Added ${n.name}.`
      game.yourPath = shortestPath(g, game.a, game.b, { nodeOk: (x) => game.board.has(x) })
      if (game.yourPath) message = ''
    }
    handle.update()
  }

  return () => {
    const won = game.yourPath !== null
    return (
      <main>
        <h1>Connect Actors</h1>
        <button type="button" mix={on('click', restart)}>Restart (new actors)</button>

        <div class="actors">
          <ActorCard id={game.a} />
          <div>↔</div>
          <ActorCard id={game.b} />
        </div>

        <h2>Your board</h2>
        {game.added.length === 0 && (
          <p>Nothing yet. Name a movie, show, or person connected to either actor.</p>
        )}
        <BoardGraph key={game.n} g={g} a={game.a} b={game.b} board={game.board} path={game.yourPath} />
        <p class="legend">
          <span class="swatch" style={{ background: '#f28b82' }} /> movie{' '}
          <span class="swatch" style={{ background: '#c5a3f5' }} /> TV{' '}
          <span class="swatch round" style={{ background: '#8ab4f8' }} /> person
        </p>

        {won && <Result game={game} />}

        <p class="message" role="status">{message}</p>
        {!won && <GuessBox exclude={game.board} onChoose={choose} />}
      </main>
    )
  }
}

function ActorCard(handle: Handle<{ id: NodeId }>) {
  return () => {
    const n = node(handle.props.id)
    const initials = n.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('')
    return (
      <div class="actor">
        {n.image ? <img class="pic" src={n.image} alt={n.name} /> : <div class="pic">{initials}</div>}
        <div>{n.name}</div>
      </div>
    )
  }
}

function Result(handle: Handle<{ game: Game }>) {
  return () => {
    const { game } = handle.props
    const yours = game.yourPath!
    const best = shortestPath(g, game.a, game.b)!
    const bestActors = shortestPath(g, game.a, game.b, { edgeOk: castOnly })
    return (
      <section class="result">
        <h2>🎉 Connected!</h2>
        <p>
          You did it in {game.guesses} guesses.
          {titleHops(yours) === titleHops(best) ? " That's the shortest possible!" : ''}
        </p>
        <p><b>Your path:</b> {pathText(yours)}</p>
        <p><b>Shortest path:</b> {pathText(best)}</p>
        <p><b>Shortest path (actors only):</b> {pathText(bestActors)}</p>
      </section>
    )
  }
}

/** Text input with a suggestion listbox (ARIA combobox pattern). */
function GuessBox(handle: Handle<{ exclude: Set<NodeId>; onChoose: (id: NodeId) => void }>) {
  let query = ''
  let active = 0
  let open = false
  let input: HTMLInputElement | undefined

  handle.queueTask(() => input?.focus())

  const matches = () => (open ? search(g, query, handle.props.exclude) : [])

  function pick(id: NodeId) {
    query = ''
    open = false
    handle.props.onChoose(id)
    handle.update()
  }

  return () => {
    const list = matches()
    const listId = `${handle.id}-list`
    return (
      <div class="combo">
        {list.length > 0 && (
          <ul id={listId} role="listbox" class="suggestions">
            {list.map((n, i) => (
              <li
                key={n.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                mix={on('mousedown', (e) => {
                  e.preventDefault() // keep focus in the input
                  pick(n.id)
                })}
              >
                {label(n)} · {kindLabel(n)}
              </li>
            ))}
          </ul>
        )}
        <input
          role="combobox"
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={list.length > 0}
          aria-activedescendant={list.length > 0 ? `${listId}-${active}` : undefined}
          autocomplete="off"
          placeholder="Type a movie, show, actor, or crew member…"
          value={query}
          mix={[
            ref((el) => (input = el)),
            on('input', (e) => {
              query = e.currentTarget.value
              open = true
              active = 0
              handle.update()
            }),
            on('keydown', (e) => {
              const l = matches()
              if (!l.length) return
              if (e.key === 'ArrowDown') active = (active + 1) % l.length
              else if (e.key === 'ArrowUp') active = (active - 1 + l.length) % l.length
              else if (e.key === 'Enter') return pick(l[active].id)
              else if (e.key === 'Escape') open = false
              else return
              e.preventDefault()
              handle.update()
            }),
            on('blur', () => {
              open = false
              handle.update()
            }),
          ]}
        />
      </div>
    )
  }
}
