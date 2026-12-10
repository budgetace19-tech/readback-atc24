// Live ATC24 data, through the relay. Kept under the feed's limits.
import { LIVE_URL } from '../config.js';
import { AIRPORTS } from './data.js';
import { readAtis } from './me.js';
// The desktop app reads the live data itself. A website is not allowed to, so it needs the relay.
export const app = globalThis.readbackApp || null;
export const hasLive = !!app || !!LIVE_URL;
export const live = { planes: [], controllers: [], atis: {}, at: 0, error: '' };
const get = async (p) => { if (app) { const r = await app.live(p); if (r.status !== 200) throw new Error(`answered ${r.status}`); return JSON.parse(r.body); } const r = await fetch(`${LIVE_URL}/${p}`); if (!r.ok) throw new Error(`relay answered ${r.status}`); return r.json(); };

export async function refreshPlanes() {
  try {
    const d = await get('acft-data');
    live.planes = Object.entries(d).map(([callsign, a]) => ({ callsign, pilot: a.playerName, type: a.aircraftType, x: a.position.x, y: a.position.y, alt: a.altitude, speed: a.speed, knots: a.groundSpeed, heading: a.heading, ground: a.isOnGround, emergency: a.isEmergencyOccuring }));
    live.at = Date.now(); live.error = '';
  } catch (e) { live.error = `Live data is not answering (${e.message}).`; }
}
export async function refreshAtc() {
  try {
    const [c, a] = await Promise.all([get('controllers'), get('atis')]);
    live.controllers = c;
    live.atis = Object.fromEntries(a.map((x) => [x.airport, readAtis(x)]));
  } catch (e) { live.error = `Live data is not answering (${e.message}).`; }
}
export const controllersAt = (icao) => live.controllers.filter((c) => c.airport === icao && c.holder);
export function nearest(p) {
  let best = null, d = Infinity;
  for (const [icao, a] of Object.entries(AIRPORTS)) { if (a.x === null) continue; const k = Math.hypot(a.x - p.x, a.y - p.y); if (k < d) { d = k; best = icao; } }
  return { icao: best, distance: d };
}
