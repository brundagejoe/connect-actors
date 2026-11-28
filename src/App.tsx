import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { imageUrl } from './dataset.ts'
import type { Dataset } from './dataset.ts'
import {
  castOnly, connectAll, connectionTitles, describeEdge, knownFor, pickActors, sameConnection, search,
  touchesBoard,
} from './graph.ts'
import type { Connection, Graph, GraphNode, NodeId } from './graph.ts'
import { BoardGraph } from './BoardGraph.tsx'

function label(n: GraphNode): string {
  if (n.kind === 'person') return n.name
  return n.year ? `${n.name} (${n.year})` : n.name
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : word.endsWith('s') ? 'es' : 's'}`

function kindLabel(n: GraphNode): string {
  return n.kind === 'person' ? 'person' : n.type === 'tv' ? 'TV' : 'movie'
}

interface Game {
  /** Increments per game; used as a key so the graph layout resets on restart. */
  n: number
  /** The dealt actors: two, or three in 3-actor mode. */
  ends: NodeId[]
  board: Set<NodeId>
  /** How the board joins everyone, once it does. */
  yours: Connection | null
}

const MODE_KEY = 'connect-actors:count'

function savedCount(): 2 | 3 {
  try {
    return localStorage.getItem(MODE_KEY) === '3' ? 3 : 2
  } catch {
    return 2
  }
}

/** "A", "A and B", "A, B, and C" */
function listNames(names: string[]): string {
  if (names.length < 3) return names.join(' and ')
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`
}

let gameCount = 0

export function App(handle: Handle<{ data: Dataset; g: Graph }>) {
  const { g, data } = handle.props
  const node = (id: NodeId) => g.nodes.get(id)!

  let count = savedCount()

  function newGame(): Game {
    const ends = pickActors(g, count)
    return { n: ++gameCount, ends, board: new Set(ends), yours: null }
  }

  let game = newGame()
  let message = ''

  function start() {
    game = newGame()
    message = ''
    handle.update()
  }

  function setCount(next: 2 | 3) {
    count = next
    try {
      localStorage.setItem(MODE_KEY, String(next))
    } catch {
      // private mode etc.: the choice just won't stick
    }
    start()
  }

  function add(id: NodeId) {
    game.board.add(id)
    game.yours = connectAll(g, game.ends, { nodeOk: (x) => game.board.has(x) })
  }

  function choose(id: NodeId) {
    const n = node(id)
    if (!touchesBoard(g, id, game.board)) {
      message = `${n.name} doesn't connect to anything on the board yet.`
    } else {
      add(id)
      message = game.yours ? '' : `Added ${n.name}.`
    }
    handle.update()
  }

  return () => {
    const won = game.yours !== null
    const [a, b, c] = game.ends
    const trio = c !== undefined // shown A, C, B: left to right, as in the graph
    // One screen, no page scroll: header / prompt / stage (portraits + graph) / dock.
    return (
      <div class={won ? 'app won' : 'app'}>
        <header class="site-header">
          <span class="wordmark">Connect Actors</span>
          <label class="switch">
            <input type="checkbox" role="switch" checked={trio}
              mix={on('change', (e) => setCount(e.currentTarget.checked ? 3 : 2))} />
            <span class="track" aria-hidden="true" />
            3 actors
          </label>
          <button type="button" class="pill" mix={on('click', start)}>{trio ? 'New trio' : 'New pair'}</button>
        </header>

        <h1 class="hero">
          <span class="hero-lead">
            {trio ? `Connect ${listNames([a, c, b].map((id) => node(id).name))}` : `Connect ${node(a).name} to ${node(b).name}`}
          </span>{' '}
          through the movies, shows, and people between them.
        </h1>

        <section class={trio ? 'stage trio' : 'stage'}>
          <ActorCard g={g} id={a} side="a" />
          {trio && <ActorCard g={g} id={c} side="c" />}
          <div class="card graph-card">
            {game.board.size === game.ends.length && (
              <p class="empty">
                Name a movie, show, or person connected to {trio ? 'any of the actors' : 'either actor'}.
              </p>
            )}
            <BoardGraph key={game.n} g={g} ends={game.ends} board={game.board}
              paths={game.yours ? [game.yours.main, game.yours.branch] : []} />
            <p class="legend">
              <span class="swatch movie" /> Movie <span class="swatch tv" /> TV
              <span class="swatch person" /> Person
            </p>
          </div>
          <ActorCard g={g} id={b} side="b" />
        </section>

        <div class="dock">
          {won ? (
            <Result g={g} game={game} onNewPair={start} />
          ) : (
            <>
              <p class="message" role="status">{message}</p>
              <GuessBox g={g} exclude={game.board} onChoose={choose} />
            </>
          )}
          <footer class="site-footer">
            {data.source === 'tmdb' ? (
              <>
                Data and images from <a href="https://www.themoviedb.org/">TMDB</a>. This product uses the
                TMDB API but is not endorsed or certified by TMDB.
              </>
            ) : (
              'Using the small built-in prototype dataset.'
            )}
          </footer>
        </div>
      </div>
    )
  }
}

/** An actor: portrait with their name. */
function ActorCard(handle: Handle<{ g: Graph; id: NodeId; side: 'a' | 'b' | 'c' }>) {
  return () => {
    const { g, id, side } = handle.props
    const n = g.nodes.get(id)!
    const src = imageUrl(n.image, 'w342')
    const initials = n.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('')
    return (
      <figure class={`actor actor-${side}`}>
        {src ? <img class="portrait" src={src} alt="" /> : <div class="portrait">{initials}</div>}
        <figcaption class="actor-name">{n.name}</figcaption>
      </figure>
    )
  }
}

function duplicateNames(g: Graph): Set<string> {
  const seen = new Set<string>()
  const dup = new Set<string>()
  for (const n of g.nodes.values()) {
    if (n.kind !== 'person') continue
    if (seen.has(n.name)) dup.add(n.name)
    seen.add(n.name)
  }
  return dup
}

interface ResultRow { label: string; note?: string; conn: Connection | null; sameAs?: string }

/** Your connection, then the two reference connections, each on its own labeled row. */
function resultRows(
  trio: boolean, yours: Connection, best: Connection, bestActors: Connection | null,
): ResultRow[] {
  return [
    { label: trio ? 'Your connection' : 'Your path', conn: yours },
    {
      label: 'Shortest', note: 'any connection, actors or crew', conn: best,
      sameAs: sameConnection(best, yours) ? 'Same as yours.' : undefined,
    },
    {
      label: 'Shortest', note: 'actors only', conn: bestActors,
      sameAs: sameConnection(bestActors, yours) ? 'Same as yours.'
        : sameConnection(bestActors, best) ? 'Same as above.' : undefined,
    },
  ]
}

function Result(handle: Handle<{ g: Graph; game: Game; onNewPair: () => void }>) {
  // The reference answers search the whole graph; work them out once per game.
  let solved: { n: number; best: Connection; bestActors: Connection | null } | undefined
  return () => {
    const { g, game } = handle.props
    if (solved?.n !== game.n) {
      solved = {
        n: game.n,
        best: connectAll(g, game.ends)!,
        bestActors: connectAll(g, game.ends, { edgeOk: castOnly }),
      }
    }
    const yours = game.yours!
    const { best, bestActors } = solved
    const titles = connectionTitles(g, yours)
    return (
      <section class="card result">
        <div class="result-head">
          <h2 class="result-title">Connected in {plural(titles, 'title')}.</h2>
          <button type="button" class="pill dark" mix={on('click', handle.props.onNewPair)}>Play again</button>
        </div>
        {titles === connectionTitles(g, best) && <p class="result-sub">That's the shortest possible.</p>}
        {resultRows(game.ends.length > 2, yours, best, bestActors).map((row) => (
          <div class="path-row" key={`${row.label} ${row.note ?? ''}`}>
            <div class="path-tags">
              {row.label}
              {row.note && <span class="hops"> · {row.note}</span>}
              {row.conn && <span class="hops"> ({plural(connectionTitles(g, row.conn), 'title')})</span>}
            </div>
            {!row.conn ? <p class="same">No connection through actors alone.</p>
              : row.sameAs ? <p class="same">{row.sameAs}</p>
              : <ConnectionChain g={g} conn={row.conn} />}
          </div>
        ))}
      </section>
    )
  }
}

/** The main chain, plus the branch out to a third actor on its own line. */
function ConnectionChain(handle: Handle<{ g: Graph; conn: Connection }>) {
  return () => {
    const { g, conn } = handle.props
    return (
      <>
        <PathChain g={g} path={conn.main} />
        {conn.branch.length > 0 && (
          <div class="branch">
            <span class="link" aria-label="branching from">↳</span>
            <PathChain g={g} path={conn.branch} />
          </div>
        )}
      </>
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
  // Only people who share a name with someone else get a "known for" title, to tell them apart
  // (showing it for everyone would give away connections).
  const sharedNames = duplicateNames(handle.props.g)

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
                {label(n)} <span class="kind">· {kindLabel(n)}</span>
                {n.kind === 'person' && sharedNames.has(n.name) && knownFor(handle.props.g, n.id) && (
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
