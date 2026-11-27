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

`src/data.ts` is a small hand-entered prototype dataset. A real source (e.g. TMDB) will replace it.
