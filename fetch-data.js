// Used by GitHub Actions: pulls from TMDB and writes public/data.json
const fs = require('fs');
const { build } = require('./server.js');
if (!process.env.TMDB_API_KEY) { console.error('TMDB_API_KEY is not set'); process.exit(1); }
build().then((d) => { fs.writeFileSync('public/data.json', JSON.stringify(d)); console.log('Wrote public/data.json', d.updated); })
  .catch((e) => { console.error(e); process.exit(1); });
