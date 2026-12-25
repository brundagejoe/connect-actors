// Christmas edition decorations: lights, snow, Santa hats, a sleigh, a snowman, a tree,
// and a burst of presents when you win. Purely visual; nothing here touches the game.
import type { Handle } from 'remix/component'

/** A string of twinkling lights across the top of the page. */
export function Lights() {
  return () => (
    <div class="lights" aria-hidden="true">
      {Array.from({ length: 80 }, (_, i) => <span key={i} class="bulb" />)}
    </div>
  )
}

/** Falling snow behind everything. */
export function Snow() {
  return () => <div class="snow" aria-hidden="true" />
}

/** A floppy red Santa hat with a pom-pom. */
export function SantaHat(handle: Handle<{ class?: string }>) {
  return () => (
    <svg class={handle.props.class ?? 'santa-hat'} viewBox="0 0 100 80" aria-hidden="true">
      <path d="M12 62 C 18 32, 42 6, 68 8 C 82 9, 93 19, 95 31 C 87 26, 78 27, 74 34 C 72 44, 78 54, 86 62 Z"
        fill="#d42426" />
      <path d="M40 60 C 44 36, 58 16, 72 12 C 60 22, 52 40, 54 60 Z" fill="#a8121b" opacity="0.55" />
      <circle cx="94" cy="32" r="9" fill="#fff" stroke="#e4e4e4" stroke-width="1" />
      <rect x="4" y="56" width="90" height="20" rx="10" fill="#fff" stroke="#e4e4e4" stroke-width="1" />
    </svg>
  )
}

/** Santa, his sleigh, and two reindeer (Rudolph in front) flying across the sky now and then. */
export function Sleigh() {
  const reindeer = (x: number, rudolph = false) => (
    <g>
      <ellipse cx={x + 20} cy={36} rx={16} ry={8} />
      <path d={`M${x + 31} 33 L${x + 38} 20`} stroke="currentColor" stroke-width="6" stroke-linecap="round" />
      <ellipse cx={x + 42} cy={18} rx={7} ry={4.5} />
      <path d={`M${x + 38} 14 l-3 -9 M${x + 36} 9 l-5 -1 M${x + 41} 14 l1 -10 M${x + 42} 8 l5 -3`}
        stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" />
      <path d={`M${x + 9} 41 l-8 6 M${x + 13} 42 l1 10 M${x + 27} 41 l7 7 M${x + 31} 40 l10 2 M${x + 4} 34 l-5 -3`}
        stroke="currentColor" stroke-width="3" stroke-linecap="round" fill="none" />
      {rudolph && <circle class="rudolph" cx={x + 49} cy={18} r={3.2} fill="#ff2a2a" />}
    </g>
  )
  return () => (
    <div class="sleigh" aria-hidden="true">
      <svg viewBox="0 0 240 64" fill="currentColor">
        <path d="M60 28 L125 32 M60 30 L180 30" stroke="currentColor" stroke-width="1.2" fill="none" opacity="0.8" />
        {/* sack and Santa */}
        <circle cx="20" cy="22" r="10" fill="#8a5a2b" />
        <circle cx="40" cy="22" r="10" fill="#d42426" />
        <circle cx="41" cy="10" r="5.5" fill="#f6d2b8" />
        <path d="M36 8 L50 1 L46 9 Z" fill="#d42426" />
        <circle cx="50" cy="1.5" r="2" fill="#fff" />
        <path d="M37 13 q4 6 8 0 z" fill="#fff" />
        {/* sleigh */}
        <path d="M6 28 H62 Q72 28 74 16 H79 Q77 42 56 44 H14 Q4 44 6 28 Z" fill="#b3121f" stroke="#f2c14e" stroke-width="1.5" />
        <path d="M2 52 H70 Q80 52 82 44" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" />
        <path d="M18 44 V52 M52 44 V52" stroke="currentColor" stroke-width="2" />
        {reindeer(110)}
        {reindeer(166, true)}
      </svg>
    </div>
  )
}

/** A little snowman with a top hat and scarf, standing in the corner of the board. */
export function Snowman() {
  return () => (
    <svg class="snowman" viewBox="0 0 60 90" aria-hidden="true">
      <ellipse cx="30" cy="86" rx="26" ry="4" fill="#dfe8ef" />
      <circle cx="30" cy="68" r="18" fill="#fff" stroke="#cfdbe4" />
      <circle cx="30" cy="40" r="13" fill="#fff" stroke="#cfdbe4" />
      <circle cx="30" cy="20" r="10" fill="#fff" stroke="#cfdbe4" />
      <rect x="20" y="0" width="20" height="10" rx="1" fill="#1d1d1b" />
      <rect x="16" y="9" width="28" height="3" rx="1.5" fill="#1d1d1b" />
      <rect x="20" y="6" width="20" height="2.5" fill="#c8102e" />
      <circle cx="26.5" cy="18" r="1.4" fill="#1d1d1b" />
      <circle cx="33.5" cy="18" r="1.4" fill="#1d1d1b" />
      <path d="M30 21 L39 23 L30 24 Z" fill="#f08a24" />
      <path d="M19 29 Q30 34 41 29 L41 33 Q30 38 19 33 Z" fill="#1f7a46" />
      <path d="M36 33 L40 45 L35 45 L33 34 Z" fill="#1f7a46" />
      <circle cx="30" cy="38" r="1.5" fill="#1d1d1b" />
      <circle cx="30" cy="44" r="1.5" fill="#1d1d1b" />
      <circle cx="30" cy="62" r="1.6" fill="#1d1d1b" />
      <path d="M18 38 L4 30 M8 32 L5 27 M42 38 L56 28 M52 31 L56 34" stroke="#7a4b24" stroke-width="2" stroke-linecap="round" />
    </svg>
  )
}

/** A decorated tree with a star on top. */
export function Tree() {
  const balls: [number, number, string][] = [
    [24, 30, '#c8102e'], [36, 40, '#f2c14e'], [20, 50, '#4a7fd4'], [40, 58, '#c8102e'],
    [28, 66, '#f2c14e'], [14, 70, '#c8102e'], [46, 72, '#4a7fd4'],
  ]
  return () => (
    <svg class="xmas-tree" viewBox="0 0 60 90" aria-hidden="true">
      <rect x="25" y="76" width="10" height="12" fill="#7a4b24" />
      <path d="M30 10 L46 38 H38 L52 60 H42 L58 80 H2 L18 60 H8 L22 38 H14 Z" fill="#1f7a46" stroke="#155c34" />
      <path d="M16 46 Q32 54 44 42 M12 66 Q30 76 50 62" stroke="#f2c14e" stroke-width="1.5" fill="none" />
      {balls.map(([x, y, c]) => <circle cx={x} cy={y} r="3" fill={c} />)}
      <path class="tree-star" d="M30 0 L32.4 6.6 L39.5 6.9 L33.9 11.2 L35.9 18 L30 14 L24.1 18 L26.1 11.2 L20.5 6.9 L27.6 6.6 Z"
        fill="#f2c14e" />
    </svg>
  )
}

const CONFETTI = ['🎁', '⭐', '❄️', '🎄', '🔔', '🍪', '🦌', '⛄', '🎅', '🍬']

/** A one-time shower of presents and stars when you connect everyone. */
export function Celebration(_handle: Handle<{ round: number }>) {
  const pieces = Array.from({ length: 48 }, (_, i) => ({
    emoji: CONFETTI[i % CONFETTI.length],
    x: Math.random() * 100,
    delay: Math.random() * 1.2,
    dur: 2.4 + Math.random() * 1.8,
    spin: Math.round((Math.random() - 0.5) * 720),
    size: 18 + Math.random() * 18,
  }))
  return () => (
    <div class="celebration" aria-hidden="true">
      {pieces.map((p, i) => (
        <span key={i} style={{
          left: `${p.x}vw`, fontSize: p.size, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`,
          '--spin': `${p.spin}deg`,
        }}>{p.emoji}</span>
      ))}
    </div>
  )
}
