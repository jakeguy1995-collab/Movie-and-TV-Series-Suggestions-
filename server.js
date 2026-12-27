// Upcoming Watch: dependency-free Node server (Node 18+).
// Fetches upcoming and recently released films and TV from TMDB, caches to data.json, serves the web app.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const KEY = process.env.TMDB_API_KEY || '';          // v3 API key OR v4 read-access token
const REGION = process.env.REGION || 'GB';
const LANG = process.env.LANGUAGE || 'en-GB';
const REFRESH_HOURS = Number(process.env.REFRESH_HOURS || 6);
const RECENT_DAYS = Number(process.env.RECENT_DAYS || 60);   // how far back "Just released" goes
const UPCOMING_DAYS = Number(process.env.UPCOMING_DAYS || 180);
const DATA_FILE = path.join(__dirname, 'data.json');
const PUBLIC = path.join(__dirname, 'public');

const MOVIE_GENRES = { Action: 28, Comedy: 35, Drama: 18, 'Sci-Fi': 878, Horror: 27, Thriller: 53, Animation: 16, Family: 10751, Romance: 10749, Documentary: 99 };
const TV_GENRES = { 'Action & Adventure': 10759, Comedy: 35, Drama: 18, 'Sci-Fi & Fantasy': 10765, Crime: 80, Mystery: 9648, Animation: 16, Kids: 10762, Reality: 10764, Documentary: 99 };

const DAY = 24 * 60 * 60 * 1000;
const iso = (d) => d.toISOString().slice(0, 10);

async function tmdb(endpoint, params = {}) {
  const url = new URL('https://api.themoviedb.org/3' + endpoint);
  const headers = { accept: 'application/json' };
  if (KEY.length > 40) headers.Authorization = 'Bearer ' + KEY; else url.searchParams.set('api_key', KEY);
  url.searchParams.set('language', LANG);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`TMDB ${res.status} for ${endpoint}`);
  return res.json();
}

const slim = (type) => (r) => ({
  id: r.id,
  type,
  title: r.title || r.name,
  date: r.release_date || r.first_air_date || null,
  overview: r.overview || '',
  poster: r.poster_path ? 'https://image.tmdb.org/t/p/w342' + r.poster_path : null,
  popularity: Math.round(r.popularity || 0),
  genres: r.genre_ids || [],
  lang: r.original_language || '',
  link: `https://www.themoviedb.org/${type}/${r.id}`,
});

async function build() {
  const now = new Date();
  const today = iso(now);
  const upTo = iso(new Date(+now + UPCOMING_DAYS * DAY));
  const recentFrom = iso(new Date(+now - RECENT_DAYS * DAY));

  const movieDate = 'primary_release_date';
  const tvDate = 'first_air_date';
  const common = { include_adult: 'false' };
  const bases = {
    upcoming: {
      movie: { ...common, [movieDate + '.gte']: today, [movieDate + '.lte']: upTo, region: REGION, with_release_type: '2|3' },
      tv: { ...common, [tvDate + '.gte']: today, [tvDate + '.lte']: upTo },
    },
    recent: {
      movie: { ...common, [movieDate + '.gte']: recentFrom, [movieDate + '.lte']: today, region: REGION, with_release_type: '2|3' },
      tv: { ...common, [tvDate + '.gte']: recentFrom, [tvDate + '.lte']: today },
    },
  };

  async function rows(mode, type) {
    const genres = type === 'movie' ? MOVIE_GENRES : TV_GENRES;
    const dateField = type === 'movie' ? movieDate : tvDate;
    // Keep only titles that have artwork and sit inside the right date window.
    const keep = (x) => x.poster && x.date && (mode === 'upcoming' ? x.date >= today : x.date <= today);
    const get = async (extra) => (await tmdb(`/discover/${type}`, { ...bases[mode][type], ...extra })).results.map(slim(type)).filter(keep).slice(0, 20);
    const out = {};
    if (mode === 'upcoming') {
      out['Most anticipated'] = await get({ sort_by: 'popularity.desc' });
      out[type === 'movie' ? 'Coming soonest' : 'Premiering soonest'] = await get({ sort_by: dateField + '.asc' });
    } else {
      out['Most popular'] = await get({ sort_by: 'popularity.desc' });
      out['Newest'] = await get({ sort_by: dateField + '.desc' });
    }
    for (const [name, id] of Object.entries(genres)) {
      const list = await get({ sort_by: 'popularity.desc', with_genres: id });
      list.sort((a, b) => (mode === 'upcoming' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));
      out[name] = list;
    }
    for (const k of Object.keys(out)) if (!out[k].length) delete out[k];
    return out;
  }

  const result = { updated: new Date().toISOString(), region: REGION, upcoming: {}, recent: {} };
  for (const mode of ['upcoming', 'recent']) {
    result[mode].movies = await rows(mode, 'movie');
    result[mode].tv = await rows(mode, 'tv');
  }
  return result;
}

function sample() {
  const d = (n) => iso(new Date(Date.now() + n * DAY));
  const mk = (type, t, n, g) => ({ id: Math.floor(Math.random() * 1e6), type, title: t, date: d(n), overview: 'Demo data. Add a TMDB_API_KEY to see real listings.', poster: null, popularity: 0, genres: g, lang: 'en', link: '#' });
  return {
    updated: new Date().toISOString(), region: REGION, demo: true,
    upcoming: { movies: { 'Most anticipated': [mk('movie', 'Sample Film One', 10, [28]), mk('movie', 'Sample Film Two', 24, [35])] }, tv: { 'Most anticipated': [mk('tv', 'Sample Series', 7, [18])] } },
    recent: { movies: { 'Most popular': [mk('movie', 'Sample Recent Film', -5, [28])] }, tv: { 'Most popular': [mk('tv', 'Sample Recent Series', -9, [18])] } },
  };
}

let cache = null;
try { cache = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch {}
if (cache && !cache.upcoming) cache = null; // old data format

async function refresh() {
  if (!KEY) { cache = cache || sample(); console.log('No TMDB_API_KEY set: serving demo data.'); return; }
  try {
    cache = await build();
    fs.writeFileSync(DATA_FILE, JSON.stringify(cache));
    console.log('Refreshed', cache.updated);
  } catch (e) { console.error('Refresh failed (keeping old data):', e.message); cache = cache || sample(); }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

function start() {
  http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/api/data' || p === '/data.json') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-cache' }); return res.end(JSON.stringify(cache || sample())); }
    const file = path.join(PUBLIC, p === '/' ? 'index.html' : path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      res.end(buf);
    });
  }).listen(PORT, () => console.log(`Upcoming Watch on http://localhost:${PORT}`));
  refresh();
  setInterval(refresh, REFRESH_HOURS * 3600 * 1000);
}

if (require.main === module) start();
module.exports = { build };
