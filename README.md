# Connect Actors

Connect two randomly assigned actors through movies, TV shows, actors, and crew, using as few steps as you can.

Built with [Remix 3](https://remix.run) (`remix/component`), TypeScript, and Vite. It is a static site deployed to GitHub Pages.

## Develop

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # graph/game logic tests (node --test)
npm run build      # typecheck + static build into dist/
```

## Deploy

Push to `main`. The workflow in `.github/workflows/deploy.yml` builds the site and publishes it.
One-time setup: in the GitHub repo, go to **Settings → Pages → Source** and choose **GitHub Actions**.

## Data

Real data comes from [TMDB](https://www.themoviedb.org/): the most-voted ~2,000 movies and ~500 TV shows,
with top-billed cast and key crew (director, writer, composer, cinematographer, TV creator).
Documentaries and news/reality/talk shows are excluded because they connect everyone to everyone.

1. Put your TMDB **API Read Access Token** in `.env` (git-ignored): `TMDB_TOKEN=eyJ...`
2. `npm run data` writes `public/data.json` (git-ignored), which the app loads.

Without `public/data.json`, the app falls back to the small hand-entered dataset in `src/data.ts`.
In CI, add the token as the `TMDB_TOKEN` repository secret; the workflow rebuilds the data on every
deploy and weekly.

## Game modes

- **New random pair**: two random well-known actors.
- **Today's puzzle** (`#daily`): the same pair for everyone on a given UTC date.
- **Hint**: adds the next step of a shortest route to your board.
