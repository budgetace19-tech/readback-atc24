// The controllers along a flight, whether each one is ready, and which one you are hearing now. No DOM here.
import { AIRPORTS, CENTERS, centerOf } from './data.js';
import { PRINTED, ADDED, FIELDS, AREAS } from './chart.js';

export const spot = (n) => FIELDS[n] || PRINTED[n] || ADDED[n] || null;
const inside = ([x, y], poly) => poly.reduce((c, [ax, ay], i) => { const [bx, by] = poly.at(i - 1); return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !c : c; }, false);
export const areaAt = (p) => Object.keys(AREAS).find((k) => inside(p, AREAS[k]));

/** The Centers a route flies through, in order. Short clips of a corner are left out. */
export function centersOn(from, words, to) {
  const pts = [from, ...words, to].map(spot).filter(Boolean), runs = [];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]], len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(len / 4));
    for (let j = 0; j < n; j++) {
      const k = areaAt([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
      if (k && runs.at(-1)?.k === k) runs.at(-1).d += len / n; else if (k) runs.push({ k, d: len / n });
    }
  }
  const first = centerOf(from)?.code, last = centerOf(to)?.code, out = [first];
  for (const r of runs) if (r.d >= 30 && r.k !== out.at(-1) && r.k !== last) out.push(r.k);
  if (last !== out.at(-1)) out.push(last);
  return out.filter(Boolean);
}

/** Everyone you will talk to: the airport, each Center, the other airport. extra: Centers ATC sent you to that were not on the plan. */
export function stopsOn({ from, to, route = '' }, extra = []) {
  const codes = centersOn(from, route.toUpperCase().split(/[\s,>-]+/).filter(Boolean), to);
  for (const x of extra) if (!codes.includes(x)) codes.splice(Math.max(1, codes.length - 1), 0, x);
  const airport = (icao) => ({ key: icao, name: AIRPORTS[icao].name, icao, freq: '' });
  return [airport(from), ...codes.map((code) => { const c = CENTERS.find((x) => x.code === code); return { key: code, name: `${c.name} Center`, icao: code === centerOf(from)?.code ? from : code === centerOf(to)?.code ? to : c.airports[0], freq: c.freq }; }), airport(to)];
}

/* ---------- red, yellow, green ---------- */
export const MINUTE = 60;
const talk = (p) => p.lines + (p.pilots || 0);
/** Ready after a minute, or sooner once enough of this controller has been heard. Silence never counts as ready. */
export const enough = (p) => (p.secs >= MINUTE && talk(p) >= 1) || (p.lines >= 4 && p.speech >= 12);
export const progress = (p) => Math.min(1, Math.max(p.secs / MINUTE, Math.min(p.lines / 4, p.speech / 12)));
export function light(p, { here, listening }) {
  const ready = enough(p);
  if (here && listening) return ready ? 'green' : 'yellow';
  if (here) return 'red';
  return ready ? 'green' : 'red';
}
export const isQuiet = (p) => p.secs >= MINUTE && !talk(p);

/* ---------- following frequency changes ---------- */
export const stationKey = (s) => (!s ? null : s.center?.code || (typeof s.center === 'string' && s.center) || ((s.position || s.pos) === 'CTR' ? centerOf(s.icao)?.code : s.icao) || null);
export const newFollow = () => ({ expect: null, since: 0, odd: null, oddAt: 0 });
/**
 * Works out from one heard line whether you changed voice channel. Returns the new stop, or null.
 * someCenter: a Center was named but the name was not understood. heard: the station named on the radio. sentTo: where ATC just sent you. atc: a controller is speaking.
 */
export function follow(f, { at, keys, heard, sentTo, atc, someCenter, now }) {
  let move = null;
  if (heard && heard !== at) {
    const near = keys.includes(heard) && Math.abs(keys.indexOf(heard) - keys.indexOf(at)) === 1;
    // The next controller, or the one ATC sent you to: one mention is enough. Anyone else needs two.
    if (heard === f.expect || near || (f.odd === heard && now - f.oddAt < 120000)) move = heard; else { f.odd = heard; f.oddAt = now; }
  } else if (!heard && someCenter && f.expect?.endsWith('CC') && f.expect !== at && !sentTo) move = f.expect;
  else if (!heard && f.expect && atc && !sentTo && now - f.since > 25000) move = f.expect; // sent away, and a controller is talking again
  if (move) Object.assign(f, newFollow());
  if (sentTo && sentTo !== (move || at)) { f.expect = sentTo; f.since = now; }
  if (f.expect && now - f.since > 300000) f.expect = null;
  return move;
}
