import { on, ref } from 'remix/component'
import type { Handle, RemixNode } from 'remix/component'
import { imageUrl } from './dataset.ts'
import type { Dataset } from './dataset.ts'
import {
  castOnly, describeEdge, knownFor, pickPair, search, seededRandom, shortestPath, titleHops, touchesBoard,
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
    return { n: ++gameCount, mode, a, b, board: new Set([a, b]), guesses: 0, misses: 0, yourPath: null }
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

  return () => {
    const won = game.yourPath !== null
    const nameA = node(game.a).name
    const nameB = node(game.b).name
    return (
      <div class="page">
        <header class="site-header">
          <span class="wordmark">Connect Actors</span>
          <nav class="pills">
            <button type="button" class="pill" aria-pressed={game.mode === 'random'}
              mix={on('click', () => start('random'))}>New random pair</button>
            <button type="button" class="pill" aria-pressed={game.mode === 'daily'}
              mix={on('click', () => start('daily'))}>Today's puzzle</button>
          </nav>
        </header>

        <main>
          <h1 class="hero">
            <span class="hero-lead">Connect {nameA} to {nameB}.</span>{' '}
            Name the movies, shows, and people that link them, in as few steps as you can.
          </h1>
          {game.mode === 'daily' && <p class="eyebrow">Daily puzzle · {today()}</p>}

          <div class="actors">
            <ActorCard g={g} id={game.a} />
            <div class="versus" aria-hidden="true">→</div>
            <ActorCard g={g} id={game.b} />
          </div>

          <SectionLabel>
            Your board
            <span class="stats">
              {plural(game.guesses, 'guess')} · {plural(game.misses, 'miss')}
            </span>
          </SectionLabel>

          <div class="card graph-card">
            {game.board.size === 2 && (
              <p class="empty">Nothing yet. Name a movie, show, or person connected to either actor.</p>
            )}
            <BoardGraph key={game.n} g={g} a={game.a} b={game.b} board={game.board} path={game.yourPath} />
            <p class="legend">
              <span class="swatch movie" /> Movie <span class="swatch tv" /> TV
              <span class="swatch person" /> Person <span class="swatch end" /> Your actors
            </p>
          </div>

          {won && <Result g={g} game={game} />}

          {!won && (
            <div class="guess-area">
              <GuessBox g={g} exclude={game.board} onChoose={choose} />
            </div>
          )}
          <p class="message" role="status">{message}</p>
        </main>

        <footer class="site-footer">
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
      </div>
    )
  }
}

/** Small bold label between hairline rules. */
function SectionLabel(handle: Handle<{ children?: RemixNode }>) {
  return () => <div class="section-label">{handle.props.children}</div>
}

function ActorCard(handle: Handle<{ g: Graph; id: NodeId }>) {
  return () => {
    const n = handle.props.g.nodes.get(handle.props.id)!
    const src = imageUrl(n.image)
    const initials = n.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('')
    return (
      <div class="card actor">
        {src ? <img class="pic" src={src} alt="" /> : <div class="pic">{initials}</div>}
        <div class="actor-name">{n.name}</div>
      </div>
    )
  }
}

interface PathRow { path: NodeId[]; tags: string[] }

/**
 * Collapse the three result paths into as few rows as possible. A path counts as "shortest"
 * if it has the minimum number of titles, even if BFS found a different route of that length.
 */
function resultRows(g: Graph, yours: NodeId[], best: NodeId[], bestActors: NodeId[] | null): PathRow[] {
  const allCast = (p: NodeId[]) => p.every((id, i) => i === 0 || castOnly(g.adj.get(p[i - 1])!.get(id)!))
  const rows: PathRow[] = [{ path: yours, tags: ['Your path'] }]
  const place = (path: NodeId[], tag: string, qualifies: (p: NodeId[]) => boolean) => {
    const row = rows.find((r) => qualifies(r.path))
    if (row) row.tags.push(tag)
    else rows.push({ path, tags: [tag] })
  }
  place(best, 'Shortest', (p) => titleHops(p) === titleHops(best))
  if (bestActors) {
    place(bestActors, 'Shortest (actors only)', (p) => allCast(p) && titleHops(p) === titleHops(bestActors))
  }
  return rows
}

function Result(handle: Handle<{ g: Graph; game: Game }>) {
  return () => {
    const { g, game } = handle.props
    const yours = game.yourPath!
    const best = shortestPath(g, game.a, game.b)!
    const bestActors = shortestPath(g, game.a, game.b, { edgeOk: castOnly })
    const rows = resultRows(g, yours, best, bestActors)
    return (
      <section class="card result">
        <h2 class="result-title">Connected in {plural(titleHops(yours), 'title')}.</h2>
        <p class="result-sub">
          {plural(game.guesses, 'guess')} · {plural(game.misses, 'miss')}
          {rows[0].tags.includes('Shortest') ? " · That's the shortest possible!" : ''}
        </p>
        {rows.map((row) => (
          <div class="path-row" key={row.tags.join()}>
            <div class="path-tags">
              {row.tags.join(' · ')} <span class="hops">({plural(titleHops(row.path), 'title')})</span>
            </div>
            <PathChain g={g} path={row.path} />
          </div>
        ))}
      </section>
    )
  }
}

/** A path as a row of chips: person pills and title boxes, job shown only on crew links. */
function PathChain(handle: Handle<{ g: Graph; path: NodeId[] }>) {
  return () => {
    const { g, path } = handle.props
    return (
      <div class="chain">
        {path.map((id, i) => {
          const n = g.nodes.get(id)!
          const job = i > 0 ? describeEdge(g, path[i - 1], id) : ''
          const cls = n.kind === 'person' ? 'chip person' : `chip title ${n.type}`
          return (
            <>
              {i > 0 && <span class="link">{job && job !== 'Actor' ? <small>{job}</small> : null}→</span>}
              <span class={cls}>
                {n.name}
                {n.kind === 'title' && n.year ? <small> {n.year}</small> : null}
              </span>
            </>
          )
        })}
      </div>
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
