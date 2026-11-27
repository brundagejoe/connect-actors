import { on, ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { imageUrl } from './dataset.ts'
import type { Dataset } from './dataset.ts'
import {
  castOnly, describeEdge, knownFor, pickPair, search, shortestPath, titleHops, touchesBoard,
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

interface Game {
  /** Increments per game; used as a key so the graph layout resets on restart. */
  n: number
  a: NodeId
  b: NodeId
  board: Set<NodeId>
  guesses: number
  misses: number
  yourPath: NodeId[] | null
}


let gameCount = 0

export function App(handle: Handle<{ data: Dataset; g: Graph }>) {
  const { g, data } = handle.props
  const node = (id: NodeId) => g.nodes.get(id)!

  function newGame(): Game {
    const [a, b] = pickPair(g)
    return { n: ++gameCount, a, b, board: new Set([a, b]), guesses: 0, misses: 0, yourPath: null }
  }

  let game = newGame()
  let message = ''

  function start() {
    game = newGame()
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
    // One screen, no page scroll: header / prompt / stage (portraits + graph) / dock.
    return (
      <div class={won ? 'app won' : 'app'}>
        <header class="site-header">
          <span class="wordmark">Connect Actors</span>
          <span class="stats">{plural(game.guesses, 'guess')} · {plural(game.misses, 'miss')}</span>
          <button type="button" class="pill" mix={on('click', start)}>New pair</button>
        </header>

        <h1 class="hero">
          <span class="hero-lead">Connect {nameA} to {nameB}</span>{' '}
          through the movies, shows, and people between them.
        </h1>

        <section class="stage">
          <ActorCard g={g} id={game.a} side="a" />
          <div class="card graph-card">
            {game.board.size === 2 && (
              <p class="empty">Name a movie, show, or person connected to either actor.</p>
            )}
            <BoardGraph key={game.n} g={g} a={game.a} b={game.b} board={game.board} path={game.yourPath} />
            <p class="legend">
              <span class="swatch movie" /> Movie <span class="swatch tv" /> TV
              <span class="swatch person" /> Person
            </p>
          </div>
          <ActorCard g={g} id={game.b} side="b" />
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
function ActorCard(handle: Handle<{ g: Graph; id: NodeId; side: 'a' | 'b' }>) {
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

function Result(handle: Handle<{ g: Graph; game: Game; onNewPair: () => void }>) {
  return () => {
    const { g, game } = handle.props
    const yours = game.yourPath!
    const best = shortestPath(g, game.a, game.b)!
    const bestActors = shortestPath(g, game.a, game.b, { edgeOk: castOnly })
    const rows = resultRows(g, yours, best, bestActors)
    return (
      <section class="card result">
        <div class="result-head">
          <h2 class="result-title">Connected in {plural(titleHops(yours), 'title')}.</h2>
          <button type="button" class="pill dark" mix={on('click', handle.props.onNewPair)}>Play again</button>
        </div>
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
