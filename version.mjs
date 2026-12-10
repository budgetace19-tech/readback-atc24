// Run "node version.mjs" after changing anything in js/, css/ or map.webp.
// It stamps a new version into index.html, so browsers never mix old and new files.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const here = (p) => new URL(p, import.meta.url);
export function version() {
  const h = createHash('sha256');
  for (const f of [...readdirSync(here('js/')).filter((f) => f.endsWith('.js')).sort().map((f) => `js/${f}`), 'css/style.css', 'map.webp', 'config.js']) h.update(f).update(readFileSync(here(f)));
  return h.digest('hex').slice(0, 8);
}
export function stamp(html, v) {
  const files = ['./config.js', ...readdirSync(here('js/')).filter((f) => f.endsWith('.js') && f !== 'app.js').sort().map((f) => `./js/${f}`)];
  const map = `<script type="importmap">${JSON.stringify({ imports: Object.fromEntries(files.map((f) => [f, `${f}?v=${v}`])) })}</script>`;
  return html.replace(/<script type="importmap">.*?<\/script>\n/s, '').replace(/css\/style\.css(\?v=\w+)?"/, `css/style.css?v=${v}"`)
    .replace(/<script type="module" src="js\/app\.js(\?v=\w+)?">/, `${map}\n<script type="module" src="js/app.js?v=${v}">`);
}
if (process.argv[1] && import.meta.url.endsWith('version.mjs') && process.argv[1].endsWith('version.mjs')) {
  const v = version(); writeFileSync(here('index.html'), stamp(readFileSync(here('index.html'), 'utf8'), v)); console.log(`Version ${v}`);
}
