// Upcoming Watch: dependency-free Node server (Node 18+).
// Fetches upcoming films and TV from TMDB on a schedule, caches to data.json, serves the web app.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const KEY = process.env.TMDB_API_KEY || '';          // v3 API key OR v4 read-access token
const REGION = process.env.REGION || 'GB';
const LANG = process.env.LANGUAGE || 'en-GB';
const REFRESH_HOURS = Number(process.env.REFRESH_HOURS || 6);
const DATA_FILE = path.join(__dirname, 'data.json');
const PUBLIC = path.join(__dirname, 'public');

const MOVIE_GENRES = { Action: 28, Comedy: 35, Drama: 18, 'Sci-Fi': 878, Horror: 27, Thriller: 53, Animation: 16, Family: 10751, Romance: 10749, Documentary: 99 };
const TV_GENRES = { 'Action & Adventure': 10759, Comedy: 35, Drama: 18, 'Sci-Fi & Fantasy': 10765, Crime: 80, Mystery: 9648, Animation: 16, Kids: 10762, Reality: 10764, Documentary: 99 };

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
  link: `https://www.themoviedb.org/${type}/${r.id}`,
});

const byDate = (a, b) => (a.date || '9').localeCompare(b.date || '9');

async function build() {
  const today = new Date();
  const from = iso(today);
  const to = iso(new Date(today.getTime() + 1000 * 60 * 60 * 24 * 180)); // next ~6 months

  const movieBase = { 'primary_release_date.gte': from, 'primary_release_date.lte': to, region: REGION, with_release_type: '2|3', sort_by: 'popularity.desc', include_adult: 'false' };
  const tvBase = { 'first_air_date.gte': from, 'first_air_date.lte': to, sort_by: 'popularity.desc', include_adult: 'false' };

  const out = { updated: new Date().toISOString(), region: REGION, movies: {}, tv: {} };

  const top = async (type, base, label) => {
    const j = await tmdb(`/discover/${type}`, base);
    return j.results.map(slim(type)).filter((x) => x.date && x.date >= from);
  };

  // Headline rows
  out.movies['Most anticipated'] = (await top('movie', movieBase)).slice(0, 20);
  out.movies['Coming soonest'] = (await top('movie', { ...movieBase, sort_by: 'primary_release_date.asc' })).slice(0, 20);
  out.tv['Most anticipated'] = (await top('tv', tvBase)).slice(0, 20);
  out.tv['Premiering soonest'] = (await top('tv', { ...tvBase, sort_by: 'first_air_date.asc' })).slice(0, 20);

  // Genre rows
  for (const [name, id] of Object.entries(MOVIE_GENRES)) {
    out.movies[name] = (await top('movie', { ...movieBase, with_genres: id })).slice(0, 20).sort(byDate);
  }
  for (const [name, id] of Object.entries(TV_GENRES)) {
    out.tv[name] = (await top('tv', { ...tvBase, with_genres: id })).slice(0, 20).sort(byDate);
  }
  // Drop empty rows
  for (const k of ['movies', 'tv']) for (const g of Object.keys(out[k])) if (!out[k][g].length) delete out[k][g];
  return out;
}

function sample() {
  const mk = (type, t, d, o) => ({ id: Math.random(), type, title: t, date: d, overview: o, poster: null, popularity: 0, link: '#' });
  const d = (n) => iso(new Date(Date.now() + n * 864e5));
  return {
    updated: new Date().toISOString(), region: REGION, demo: true,
    movies: { 'Most anticipated': [mk('movie', 'Sample Film One', d(10), 'Demo data. Add a TMDB_API_KEY to see real listings.'), mk('movie', 'Sample Film Two', d(24), 'Demo data.')], Comedy: [mk('movie', 'Sample Comedy', d(15), 'Demo data.')] },
    tv: { 'Most anticipated': [mk('tv', 'Sample Series', d(7), 'Demo data. Add a TMDB_API_KEY to see real listings.')], Drama: [mk('tv', 'Sample Drama', d(30), 'Demo data.')] },
  };
}

let cache = null;
try { cache = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch {}

async function refresh() {
  if (!KEY) { cache = cache || sample(); console.log('No TMDB_API_KEY set: serving demo data.'); return; }
  try {
    cache = await build();
    fs.writeFileSync(DATA_FILE, JSON.stringify(cache));
    console.log('Refreshed', cache.updated);
  } catch (e) { console.error('Refresh failed (keeping old data):', e.message); cache = cache || sample(); }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

function start() { http.createServer((req, res) => {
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
