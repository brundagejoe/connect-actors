// Usage: TMDB_TOKEN=... npm run data
// Writes public/data.json, which the app loads instead of the prototype data.
import { mkdir, writeFile } from 'node:fs/promises'
import { buildDataset, createTmdbClient } from './tmdb.ts'

const api = createTmdbClient({ token: process.env.TMDB_TOKEN, apiKey: process.env.TMDB_API_KEY })
const started = Date.now()
const data = await buildDataset(api, {
  moviePages: Number(process.env.MOVIE_PAGES ?? 100),
  tvPages: Number(process.env.TV_PAGES ?? 25),
  log: console.log,
})

await mkdir('public', { recursive: true })
const json = JSON.stringify(data)
await writeFile('public/data.json', json)
console.log(
  `Wrote public/data.json: ${data.titles.length} titles, ${Object.keys(data.people).length} people, ` +
  `${(json.length / 1e6).toFixed(1)} MB in ${((Date.now() - started) / 1000).toFixed(0)}s`,
)
