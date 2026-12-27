# Upcoming Watch

Upcoming films and TV, grouped by category, refreshed automatically from TMDB.

## Run it

1. Get a free TMDB key: https://www.themoviedb.org/settings/api (either the v3 API key or the v4 read-access token works).
2. Needs Node 18+. No npm install required.

```
TMDB_API_KEY=your_key_here node server.js
```

Open http://localhost:3000.

## Settings (environment variables)

- `TMDB_API_KEY`: your key (without one, demo data is shown)
- `REGION`: release region, default `GB`
- `LANGUAGE`: default `en-GB`
- `REFRESH_HOURS`: how often the server re-pulls from TMDB, default `6`
- `PORT`: default `3000`

## Keeping it updated

The server refreshes itself every `REFRESH_HOURS` and the page re-checks every 30 minutes. Keep it running anywhere that hosts Node (a Raspberry Pi, a small VPS, Render, Railway, Fly.io). If a refresh fails it keeps showing the last good data.

Categories are defined at the top of `server.js` (`MOVIE_GENRES`, `TV_GENRES`). Edit them to taste.

## Hosting free on GitHub Pages

1. Create a GitHub repo and push this folder to the `main` branch.
2. Repo > Settings > Secrets and variables > Actions > New repository secret: name `TMDB_API_KEY`, value your key.
3. Repo > Settings > Pages > Source: choose **GitHub Actions**.
4. Repo > Actions > "Update and deploy" > Run workflow.

Your site appears at `https://<username>.github.io/<repo>/` and rebuilds every 6 hours.
