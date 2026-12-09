// Relay for ATC24 live data. Browsers are not allowed to read it directly, so this reads it
// and passes it on. Paste this file into a free Cloudflare Worker. It stores nothing.
const SOURCE = 'https://24data.ptfs.app/';
const KEEP_SECONDS = { 'acft-data': 4, controllers: 15, atis: 60 }; // stay well under the feed's limits
const saved = {};

export async function relay(name) {
  if (!Object.hasOwn(KEEP_SECONDS, name)) return { status: 404, body: '{"error":"unknown"}' };
  const s = saved[name];
  if (s?.body && Date.now() - s.at < KEEP_SECONDS[name] * 1000) return { status: 200, body: s.body };
  if (!s?.busy) {
    saved[name] = { ...s, busy: (async () => {
      try {
        const r = await fetch(SOURCE + name, { signal: AbortSignal.timeout(8000) });
        if (!r.ok) throw new Error(`source answered ${r.status}`);
        saved[name] = { body: await r.text(), at: Date.now() };
        return { status: 200, body: saved[name].body };
      } catch (e) { saved[name] = s; return { status: 502, body: JSON.stringify({ error: String(e.message || e) }) }; }
    })() };
  }
  return saved[name].busy;
}

export default {
  async fetch(request) {
    const headers = { 'access-control-allow-origin': '*', 'content-type': 'application/json', 'cache-control': 'no-store' };
    if (request.method !== 'GET') return new Response(null, { status: request.method === 'OPTIONS' ? 204 : 405, headers });
    const r = await relay(new URL(request.url).pathname.slice(1));
    return new Response(r.body, { status: r.status, headers });
  },
};
