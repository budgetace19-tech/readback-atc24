// Finds your plane in the live data, works out which stand or taxiway it is on,
// and moves "What to do next" along with it. No DOM here.
import { AIRPORTS, AIRCRAFT } from './data.js';
import { GROUND } from './stands.js';
import { parseCallsign } from './atc.js';
import { STEPS, MAIN } from './guide.js';
import { spot } from './trip.js';

const tidy = (s) => String(s || '').normalize('NFD').toLowerCase().replace(/[^a-z0-9_]/g, '');
const far = (a, x, y) => Math.hypot(a.x - x, a.y - y);
const FIELD = 4500, STAND = 130, WAY = 160, CLOSE = 14000; // in the feed's units; 3,307 is one nautical mile

/** Your plane: by callsign first, then by Roblox name. */
export function findMe(planes, cs, pilot) {
  const want = cs && tidy(`${cs.game}${cs.number}`), name = tidy(pilot);
  return (want && planes.find((p) => tidy(p.callsign) === want)) || (name && planes.find((p) => tidy(p.pilot) === name)) || null;
}
/** Planes that could be you when the callsign does not match: the same number, or the same airline. */
export function maybeMe(planes, cs) {
  if (!cs) return [];
  const num = planes.filter((p) => p.callsign.split('-').pop() === cs.number), line = planes.filter((p) => tidy(p.callsign.replace(/-[^-]*$/, '')) === tidy(cs.game));
  return [...new Set([...num, ...line])].slice(0, 3);
}
const closest = (list, p, max) => {
  let best = null, d = max, next = Infinity;
  for (const s of list || []) { const k = Math.hypot(s[1] - p.x, s[2] - p.y); if (k < d) { next = d; d = k; best = s; } else if (k < next) next = k; }
  return best && { name: best[0], d, sure: d < 45 || next > d * 1.6 };
};
export function airportAt(p) {
  let best = null, d = Infinity;
  for (const [icao, a] of Object.entries(AIRPORTS)) if (a.x !== null && far(a, p.x, p.y) < d) { d = far(a, p.x, p.y); best = icao; }
  return { icao: best, d };
}
/** -> { air, icao, at, stand, sure, way, speed, text } ; "at" is true when you are at that airport. */
export function where(p) {
  if (!p) return null;
  const { icao, d } = airportAt(p), name = AIRPORTS[icao].name, speed = p.knots ?? p.speed, base = { air: !p.ground, icao, d, at: d < FIELD, speed, stand: '', sure: false, way: '', x: p.x, y: p.y };
  if (base.air) return { ...base, text: d < CLOSE ? `In the air near ${name}` : 'In the air' };
  if (!base.at) return { ...base, text: 'On the ground' };
  const still = speed < 2, st = still && closest(GROUND[icao]?.stands, p, STAND), way = closest(GROUND[icao]?.ways, p, WAY);
  if (st) return { ...base, stand: st.name, sure: st.sure, way: way?.name || '', text: `${st.sure ? '' : 'Around '}${/^\d/.test(st.name) ? `${st.sure ? 'Stand' : 'stand'} ${st.name}` : st.name}, ${name}` };
  return { ...base, way: way?.name || '', text: way ? `${still ? 'Stopped' : 'Taxiing'} near ${way.name}, ${name}` : `On the ground, ${name}` };
}
/** Small airports have no stand numbers on their chart. */
export const hasStands = (icao) => !!GROUND[icao]?.stands.some((s) => /^\d/.test(s[0]));
/** The empty stand closest to your plane, so you can ask for one that is really free. */
export function freeStand(icao, planes, me) {
  const list = (GROUND[icao]?.stands || []).filter((s) => /^\d/.test(s[0])), near = me && me.at && me.icao === icao ? me : AIRPORTS[icao];
  const taken = new Set(planes.filter((p) => p.ground && (p.knots ?? p.speed) < 2 && p !== me?.plane).map((p) => closest(list, p, STAND)?.name).filter(Boolean));
  return list.filter((s) => !taken.has(s[0])).sort((a, b) => far(near, a[1], a[2]) - far(near, b[1], b[2]))[0]?.[0] || '';
}

const idx = (id) => MAIN.findIndex((s) => s.id === id);
/** Moves the guide on from what your plane did. It only reacts to something that just changed, so going Back still works. */
export function moveOn(step, was, now, { from, to }) {
  if (!now || !STEPS.some((s) => s.id === step)) return step;
  const i = idx(step), around = step === 'around';
  if (now.air) {
    if (!around && i < idx('climb') && (!was || !was.air)) return now.icao === from && now.d < CLOSE ? 'climb' : 'cruise';
    if (was?.air && i >= idx('climb') && i < idx('arrive') && toGo(now, to) < CLOSE && toGo(was, to) >= CLOSE) return 'arrive';
    return step;
  }
  if (!was) return step;
  if (now.at && now.icao === to && was.air && (around || i < idx('vacate'))) return 'vacate';
  if (now.at && now.icao === to && i >= idx('vacate') && now.stand && now.sure && !(was.stand === now.stand)) return 'done';
  if (now.at && now.icao === from && i <= idx('push') && i >= 0 && was.stand && !now.stand && now.speed >= 2) return 'taxi';
  if (now.at && now.icao === from && step === 'taxi' && was.speed <= 10 && now.speed > 10) return 'hold';
  return step;
}
const toGo = (w, to) => (AIRPORTS[to]?.x == null ? Infinity : Math.hypot(AIRPORTS[to].x - w.x, AIRPORTS[to].y - w.y));

/** Reads an ATIS into its parts. */
export function readAtis(a) {
  const t = a.content || '', wind = /\b(\d{3})\/(\d{2,3})\b/.exec(t), q = /\b([QA])(\d{4})\b/.exec(t);
  return { letter: a.letter, text: t, dep: (/DEP RWY ([\dLRC ]+?)(?= ARR|\n|$)/.exec(t) || [])[1], arr: (/ARR RWY ([\dLRC ]+)/.exec(t) || [])[1]?.trim(), qnh: q ? q[0] : '',
    wind: wind ? (Number(wind[2]) === 0 ? 'calm wind' : `wind ${wind[1]}° at ${Number(wind[2])}`) : '', pressure: q ? (q[1] === 'Q' ? `QNH ${Number(q[2])}` : `altimeter ${q[2].slice(0, 2)}.${q[2].slice(2)}`) : '' };
}

/** A flight plan filed in Discord, as the live feed sends it -> the fields Readback uses. */
export function readPlan(d) {
  const cs = parseCallsign(d.callsign || '') || parseCallsign(d.realcallsign || ''), kind = tidy(d.aircraft);
  if (!cs || !AIRPORTS[d.departing] || !AIRPORTS[d.arriving] || d.departing === d.arriving) return null;
  return { call: cs.spoken, from: d.departing, to: d.arriving, rules: /vfr/i.test(d.flightrules) ? 'VFR' : 'IFR', level: /^\d{1,3}$/.test(d.flightlevel || '') ? d.flightlevel : '',
    type: (kind && AIRCRAFT.find((a) => tidy(a).includes(kind))) || String(d.aircraft || '').slice(0, 30), route: String(d.route || '').toUpperCase().split(/[\s,>.-]+/).filter((w) => spot(w) && !AIRPORTS[w]).join(' ') };
}
/** Is this filed plan yours? Your Roblox name settles it. Without one, the callsign has to match. */
export function isMyPlan(d, cs, pilot) {
  if (pilot) return tidy(d.robloxName) === tidy(pilot);
  return !!cs && [d.callsign, d.realcallsign].some((c) => { const p = parseCallsign(c || ''); return p && p.number === cs.number && tidy(p.game) === tidy(cs.game); });
}
