import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { imageUrl } from './dataset.ts'
import type { Dataset } from './dataset.ts'
import {
  castOnly, describeEdge, hint, knownFor, pickPair, search, seededRandom, shortestPath, titleHops, touchesBoard,
} from './graph.ts'
import type { Graph, GraphNode, NodeId } from './graph.ts'
import { BoardGraph } from './BoardGraph.tsx'

function label(n: GraphNode): string {
  if (n.kind === 'person') return n.name
  const bits = [n.year, n.type === 'tv' ? 'TV' : null].filter(Boolean)
  return bits.length ? `${n.name} (${bits.join(', ')})` : n.name
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : word.endsWith('s') ? 'es' : 's'}`

function kindLabel(n: GraphNode): string {
  return n.kind === 'person' ? 'person' : n.type === 'tv' ? 'TV' : 'movie'
}

/** "A —[Actor]— Title —[Director]— B" */
function pathText(g: Graph, path: NodeId[] | null): string {
  if (!path) return '(no path)'
  let out = label(g.nodes.get(path[0])!)
  for (let i = 1; i < path.length; i++) {
    out += ` —[${describeEdge(g, path[i - 1], path[i])}]— ${label(g.nodes.get(path[i])!)}`
  }
  return `${out}  (${titleHops(path)} titles)`
}

type Mode = 'random' | 'daily'

interface Game {
  /** Increments per game; used as a key so the graph layout resets on restart. */
  n: number
  mode: Mode
  a: NodeId
  b: NodeId
  board: Set<NodeId>
  guesses: number
  misses: number
  hints: number
  yourPath: NodeId[] | null
}

const today = () => new Date().toISOString().slice(0, 10) // UTC date: same puzzle worldwide
const modeFromUrl = (): Mode => (location.hash === '#daily' ? 'daily' : 'random')

let gameCount = 0

export function App(handle: Handle<{ data: Dataset; g: Graph }>) {
  const { g, data } = handle.props
  const node = (id: NodeId) => g.nodes.get(id)!

  function newGame(mode: Mode): Game {
    const [a, b] = pickPair(g, mode === 'daily' ? seededRandom(`daily:${today()}`) : Math.random)
    return { n: ++gameCount, mode, a, b, board: new Set([a, b]), guesses: 0, misses: 0, hints: 0, yourPath: null }
  }

  let game = newGame(modeFromUrl())
  let message = ''

  function start(mode: Mode) {
    history.replaceState(null, '', mode === 'daily' ? '#daily' : location.pathname + location.search)
    game = newGame(mode)
    message = ''
    handle.update()
  }

  function add(id: NodeId) {
    game.board.add(id)
    game.yourPath = shortestPath(g, game.a, game.b, { nodeOk: (x) => game.board.has(x) })
  }

  function choose(id: NodeId) {
    game.guesses++
    const n = node(id)
    if (!touchesBoard(g, id, game.board)) {
      game.misses++
      message = `${n.name} doesn't connect to anything on the board yet.`
    } else {
      add(id)
      message = game.yourPath ? '' : `Added ${n.name}.`
    }
    handle.update()
  }

  function useHint() {
    const id = hint(g, game.a, game.b, game.board)
    if (!id) return
    game.hints++
    add(id)
    message = game.yourPath ? '' : `Hint: added ${label(node(id))}.`
    handle.update()
  }

  return () => {
    const won = game.yourPath !== null
    return (
      <main>
        <h1>Connect Actors</h1>
        <p>
          <button type="button" mix={on('click', () => start('random'))}>New random pair</button>{' '}
          <button type="button" mix={on('click', () => start('daily'))}>Today's puzzle</button>{' '}
          {game.mode === 'daily' && <b>Daily puzzle · {today()}</b>}
        </p>

        <div class="actors">
          <ActorCard g={g} id={game.a} />
          <div>↔</div>
          <ActorCard g={g} id={game.b} />
        </div>

        <h2>Your board</h2>
        {game.board.size === 2 && (
          <p>Nothing yet. Name a movie, show, or person connected to either actor.</p>
        )}
        <BoardGraph key={game.n} g={g} a={game.a} b={game.b} board={game.board} path={game.yourPath} />
        <p class="legend">
          <span class="swatch" style={{ background: '#f28b82' }} /> movie{' '}
          <span class="swatch" style={{ background: '#c5a3f5' }} /> TV{' '}
          <span class="swatch round" style={{ background: '#8ab4f8' }} /> person
          {' · '}{plural(game.guesses, 'guess')}, {plural(game.misses, 'miss')}, {plural(game.hints, 'hint')}
        </p>

        {won && <Result g={g} game={game} />}

        <p class="message" role="status">{message}</p>
        {!won && (
          <>
            <GuessBox g={g} exclude={game.board} onChoose={choose} />
            <p><button type="button" mix={on('click', useHint)}>Hint (adds one step)</button></p>
          </>
        )}

        <footer>
          {data.source === 'tmdb' ? (
            <p>
              Data and images from <a href="https://www.themoviedb.org/">TMDB</a>. This product uses the
              TMDB API but is not endorsed or certified by TMDB.
              {data.generatedAt && ` Updated ${data.generatedAt.slice(0, 10)}.`}
            </p>
          ) : (
            <p>Using the small built-in prototype dataset.</p>
          )}
        </footer>
      </main>
    )
  }
}

function ActorCard(handle: Handle<{ g: Graph; id: NodeId }>) {
  return () => {
    const n = handle.props.g.nodes.get(handle.props.id)!
    const src = imageUrl(n.image)
    const initials = n.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('')
    return (
      <div class="actor">
        {src ? <img class="pic" src={src} alt={n.name} /> : <div class="pic">{initials}</div>}
        <div>{n.name}</div>
      </div>
    )
  }
}

function Result(handle: Handle<{ g: Graph; game: Game }>) {
  return () => {
    const { g, game } = handle.props
    const yours = game.yourPath!
    const best = shortestPath(g, game.a, game.b)!
    const bestActors = shortestPath(g, game.a, game.b, { edgeOk: castOnly })
    return (
      <section class="result">
        <h2>🎉 Connected!</h2>
        <p>
          {plural(game.guesses, 'guess')} ({plural(game.misses, 'miss')}), {plural(game.hints, 'hint')}.
          {titleHops(yours) === titleHops(best) ? " That's the shortest possible!" : ''}
        </p>
        <p><b>Your path:</b> {pathText(g, yours)}</p>
        <p><b>Shortest path:</b> {pathText(g, best)}</p>
        <p><b>Shortest path (actors only):</b> {pathText(g, bestActors)}</p>
      </section>
    )
  }
}

/** Text input with a suggestion listbox (ARIA combobox pattern). */
function GuessBox(handle: Handle<{ g: Graph; exclude: Set<NodeId>; onChoose: (id: NodeId) => void }>) {
  let query = ''
  let active = 0
  let open = false
  let input: HTMLInputElement | undefined

  handle.queueTask(() => input?.focus())

  const matches = () => (open ? search(handle.props.g, query, handle.props.exclude) : [])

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
                {n.kind === 'person' && knownFor(handle.props.g, n.id) && (
                  <span class="known"> — {label(knownFor(handle.props.g, n.id)!)}</span>
                )}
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
