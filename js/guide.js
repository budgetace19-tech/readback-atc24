// "What to do next": the steps of an ATC24 flight, what to say at each, and what ATC answers.
// The order and the wording follow the ATC24 community pilot guide. No DOM here.
import { AIRPORTS, CENTERS, centerOf } from './data.js';

export const centerStation = (code) => { const c = CENTERS.find((x) => x.code === code); return { key: code, name: `${c.name} Center`, channel: `${c.code} | ${c.freq}`, tip: '' }; };
const label = (icao, pos) => (pos === 'CTR' ? `${centerOf(icao)?.name || AIRPORTS[icao].name} Center` : `${AIRPORTS[icao].name} ${{ GND: 'Ground', TWR: 'Tower' }[pos]}`);

/**
 * Who to call. With live data it follows the top-down rule: no Ground means Tower, no Tower means Center.
 * @param staffed (icao, pos) => true | false | undefined (undefined when there is no live data)
 */
export function station(icao, pos, staffed = () => undefined) {
  const order = { GND: ['GND', 'TWR', 'CTR'], TWR: ['TWR', 'CTR'], CTR: ['CTR'] }[pos];
  const known = order.filter((p) => staffed(icao, p) !== undefined);
  const live = order.find((p) => staffed(icao, p));
  const use = live || pos, c = centerOf(icao);
  const freq = use === 'CTR' ? c?.freq : AIRPORTS[icao].freq[use];
  return { key: use === 'CTR' ? c?.code || icao : icao, name: label(icao, use), channel: use === 'CTR' && c ? `${c.code} | ${c.freq}` : freq ? `${label(icao, use)}, ${freq}` : label(icao, use),
    offline: known.length > 0 && !live, covering: !!live && live !== pos,
    tip: known.length ? '' : pos === 'GND' ? 'No one on Ground? Call Tower. No Tower either? Call Center.' : pos === 'TWR' ? 'No one on Tower? Call Center.' : '' };
}

// gap() marks something only the pilot knows.
const gap = (v, what) => v || `[${what}]`;
const fl = (l) => (l ? `flight level ${Number(l)}` : '[your level]');

export const STEPS = [
  { id: 'clearance', title: 'Ask for your clearance', at: ['from', 'GND'], needs: ['type', 'stand', 'atis'],
    how: 'File your flight plan first, then ask. Have something ready to write the answer down.',
    say: (f) => `${f.st.name}, ${f.cs}, ${f.type ? `${f.type}, ` : ''}${f.apron ? 'on the apron' : `stand ${gap(f.stand, 'your stand')}`}, information ${gap(f.atis, 'ATIS letter')}, request ${f.rules || 'IFR'} clearance to ${f.toName}.`,
    hear: (f) => `${f.cs}, cleared to ${f.toName} via radar vectors, initial climb 2,000 feet, squawk 2263.` },
  { id: 'push', title: 'Ask to push back and start', at: ['from', 'GND'], needs: ['stand'],
    how: 'Open the ground chart. Wait for a gap in the talking.',
    say: (f) => `${f.st.name}, ${f.cs}, ${f.apron ? 'on the apron' : `stand ${gap(f.stand, 'your stand')}`}, request push and start.`, hear: (f) => `${f.cs}, push and start approved, face north.` },
  { id: 'taxi', title: 'Ask to taxi', at: ['from', 'GND'], how: 'Finish your pushback first. Do not suggest a route. ATC picks it.',
    say: (f) => `${f.st.name}, ${f.cs}, request taxi.`, hear: (f) => `${f.cs}, taxi to holding point A5, runway ${f.depRwy}, via K, A.` },
  { id: 'hold', title: 'Taxi to the runway and tell Tower', at: ['from', 'TWR'], needs: ['point'],
    how: 'Follow the taxi route and stop before the runway. Only change to Tower when Ground tells you. Do not ask for takeoff.',
    say: (f) => `${f.st.name}, ${f.cs}, holding point ${gap(f.point, 'your holding point')}.`, hear: (f) => `${f.cs}, runway ${f.depRwy}, line up and wait.` },
  { id: 'lineup', title: 'Wait on the runway', at: ['from', 'TWR'], how: 'Line up and stop. Do not take off until you hear “cleared for takeoff”.', hear: (f) => `${f.cs}, wind 120 at 6, runway ${f.depRwy}, cleared for takeoff.` },
  { id: 'climb', title: 'Take off, then call Center', at: ['from', 'CTR'],
    how: 'Use about 70% throttle and stay under 250 knots below 3,000 feet. Change channel when Tower tells you. If Tower is quiet above 1,000 feet, remind them.',
    say: (f) => `${f.st.name}, ${f.cs}, passing [your height] for ${f.climb ? f.climb : '2,000 feet'}.`, hear: (f) => `${f.cs}, radar contact, turn right heading 360, climb flight level 40.` },
  { id: 'cruise', title: 'Cruise, and change Center when told', at: ['to', 'CTR'],
    how: 'Follow the headings ATC gives you. When ATC sends you to a new Center, change voice channel and say this. I will hear that you moved. Never turn without being told.',
    say: (f) => `${f.st.name}, ${f.cs}, ${fl(f.level)}.`, hear: (f) => `${f.cs}, radar contact.` },
  { id: 'arrive', title: 'Check in for your arrival', at: ['to', 'CTR'], needs: ['atisTo'],
    how: 'Read the arrival ATIS first. If you are still high, ask: “request descent”.',
    say: (f) => `${f.st.name}, ${f.cs}, ${fl(f.level)}, information ${gap(f.atisTo, 'arrival ATIS letter')}.`, hear: (f) => `${f.cs}, expect ILS runway ${f.arrRwy}, turn left heading 360, descend 2,000 feet.` },
  { id: 'final', title: 'Line up with the runway', at: ['to', 'CTR'], how: 'Once you are lined up with the runway, tell ATC.',
    say: (f) => `${f.cs}, established ILS ${f.arrRwy}.`, hear: (f) => `${f.cs}, contact ${f.toName} Tower.` },
  { id: 'land', title: 'Call Tower to land', at: ['to', 'TWR'], how: 'Do not land until you hear “cleared to land”. If you are not cleared in time, go around.',
    say: (f) => `${f.st.name}, ${f.cs}, ILS ${f.arrRwy}.`, hear: (f) => `${f.cs}, wind 230 at 9, runway ${f.arrRwy}, cleared to land.` },
  { id: 'vacate', title: 'Land and get off the runway', at: ['to', 'TWR'], needs: ['exit'],
    how: 'Leave at 30 to 40 knots. Your tail must be past the yellow hold lines before you call.',
    say: (f) => `${f.st.name}, ${f.cs}, fully vacated, ${gap(f.exit, 'your taxiway')}.`, hear: (f) => `${f.cs}, contact ${f.toName} Ground.` },
  { id: 'park', title: 'Ask for a stand', at: ['to', 'GND'], needs: ['exit', 'standTo'], how: 'Pick an empty stand on the ground chart.',
    say: (f) => `${f.st.name}, ${f.cs}, on ${gap(f.exit, 'your taxiway')}, request ${f.apronTo ? 'parking' : `stand ${gap(f.standTo, 'stand number')}`}.`, hear: (f) => `${f.cs}, taxi A, ${f.apronTo ? 'park on the apron' : `stand ${f.standTo || '8'}`}.` },
  { id: 'done', title: 'Taxi in and shut down', at: ['to', 'GND'], how: 'Park, shut down your engines and thank ATC if it is quiet. You do not need to ask to shut down.' },
  { id: 'around', title: 'Going around', at: ['to', 'TWR'], aside: true, how: 'Climb straight ahead to 2,000 feet, or the height ATC gives you. Then Center will bring you back in.',
    say: (f) => `${f.st.name}, ${f.cs}, going around.`, hear: (f) => `${f.cs}, fly runway heading, climb 2,000 feet.` },
];
/** You arrived in a new voice channel. Moves the guide on, but only once you are flying, so listening ahead changes nothing. */
export function arrivedAt(now, { key, from, to }) {
  const i = at(now), flying = i >= at('climb') && i < at('vacate'), a = centerOf(from)?.code, b = centerOf(to)?.code;
  if (!flying) return now;
  if (key === to) return i < at('land') ? 'land' : now;
  if (key === b && a !== b) return i < at('arrive') ? 'arrive' : now;
  if (key !== a && key !== from && CENTERS.some((c) => c.code === key)) return i < at('cruise') ? 'cruise' : now;
  return now;
}
export const MAIN = STEPS.filter((s) => !s.aside);
const at = (id) => MAIN.findIndex((s) => s.id === id);

/** Moves the guide on from what ATC just told this pilot. Returns a step id. */
export function advance(now, items, { speaking } = {}) {
  const has = (k) => items.some((i) => i.kind === k), from = at(now), airborne = now === 'around' || from >= at('climb'), landed = from >= at('vacate');
  const contact = items.find((i) => i.kind === 'contact')?.station;
  const forward = (id) => (now === 'around' || at(id) > from ? id : now);
  if (has('go-around')) return 'around';
  if (has('stop')) return 'lineup';
  if (has('land')) return 'vacate';
  if (has('takeoff')) return 'climb';
  // A pushback always means a new flight, even if the guide was left further on.
  if (has('push')) return airborne ? 'taxi' : forward('taxi');
  if (landed) {
    if (items.some((i) => i.kind === 'taxi' && /stand|gate|parking|ramp|apron/.test(i.do))) return 'done';
    return contact?.pos === 'GND' ? forward('park') : now;
  }
  if (airborne) {
    if (contact?.pos === 'TWR') return contact.icao === speaking?.from ? now : 'land';
    if (has('approach') && !items.some((i) => /Keep coming/.test(i.do))) return forward('final');
    if (items.some((i) => /^Plan for runway/.test(i.do))) return now === 'around' ? 'arrive' : forward('final');
    if (contact?.pos === 'CTR' && now === 'climb' && contact.icao === speaking?.origin) return now;
    if (contact?.pos === 'CTR') return now === 'around' ? 'arrive' : contact.icao === speaking?.dest ? forward('arrive') : forward('cruise');
    if (now === 'climb' && (has('heading') || items.some((i) => /radar/.test(i.do)))) return 'cruise';
    return now;
  }
  if (has('lineup')) return 'lineup';
  if (items.some((i) => i.kind === 'taxi' && !/^Leave the runway/.test(i.do))) return forward('hold');
  if (has('clearance')) return forward('push');
  return now;
}
