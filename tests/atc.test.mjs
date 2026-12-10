import test from 'node:test';
import assert from 'node:assert/strict';
import { normalise, parseCallsign, understand, learn, newProfile, tuning, findStation, carryOver, whoSpeaks } from '../js/atc.js';
const me = parseCallsign('EZY1581');
const kinds = (t, a = 'IRFD') => understand(t, me, { airport: a }).items.map((i) => i.kind);
const item = (t, k, a = 'IRFD') => understand(t, me, { airport: a }).items.find((i) => i.kind === k);

test('callsign forms are the same flight', () => {
  for (const c of ['EZY1581', 'HARD1581', 'hard 1581', 'Hard-1581']) { const p = parseCallsign(c); assert.equal(p.written, 'EZY1581'); assert.equal(p.game, 'Hard'); }
  assert.equal(parseCallsign('EZY1581').spoken, 'Easy 1581'); assert.equal(parseCallsign('HARD1581').spoken, 'Hard 1581');
  assert.equal(parseCallsign('air canadian 3206').written, 'ACA3206');
  assert.equal(parseCallsign('hello'), null);
});
test('numbers', () => {
  assert.equal(normalise('Hard one five eight one'), 'hard 1581');
  assert.equal(normalise('Hard fifteen eighty-one'), 'hard 1581');
  assert.equal(normalise('Hard 15-81'), 'hard 1581');
  assert.equal(normalise('two thousand five hundred feet'), '2500 feet');
  assert.equal(normalise('one one eight decimal one'), '118.1');
  assert.equal(normalise('runway two five right via Alpha one, Bravo'), 'runway 25R via A1 , B');
  assert.equal(normalise('runway 07 left'), 'runway 7L');
});
test('who it is for', () => {
  const w = (t) => understand(t, me).who;
  assert.equal(w('Hard 1581, hold position'), 'you');
  assert.equal(w('Heart 1581, hold position'), 'you');
  assert.equal(w('EZY1581, hold position'), 'you');
  assert.equal(w('Speedbird 4412, hold position'), 'other');
  assert.equal(w('Speedbird 1581, hold position'), 'other');
  assert.equal(w('Hard 1518 hold position'), 'other');
  assert.equal(w('Hard 1591 hold position'), 'maybe');
  assert.equal(w('Hard 581 hold position'), 'maybe');
  assert.equal(w('All stations, stand by'), 'none');
  assert.equal(w('Speedbird 4412 squawk 1581'), 'other');
});
test('taxi with hold short', () => {
  const r = understand('Hard 1581, taxi to holding point runway 25 right via Alpha, Bravo 2 and Charlie, hold short runway 25 center.', me, { airport: 'IRFD' });
  assert.deepEqual(r.items.map((i) => i.kind), ['taxi', 'hold']);
  assert.deepEqual(r.items[0].ways, ['A', 'B2', 'C']);
  assert.equal(r.items[0].sign, '25R'); assert.equal(r.items[1].sign, '25C');
  assert.match(r.readback, /^Taxi to runway 25 right via A, B2, C, hold short runway 25 center, Hard 1581\.$/);
});
test('clearance', () => {
  const r = understand('Hard 1581, cleared to Perth as filed, climb and maintain 3,000 feet, expect flight level 100, squawk 4231', me);
  assert.deepEqual(r.items.map((i) => i.kind), ['clearance', 'level', 'info', 'squawk']);
  assert.equal(r.items[0].sign, 'IPPH'); assert.equal(r.items[1].sign, '3,000');
});
test('runway instructions are never mixed up', () => {
  assert.deepEqual(kinds('Hard 1581 runway 25 left line up and wait'), ['lineup']);
  assert.deepEqual(kinds('Hard 1581 runway 25 left cleared for take off'), ['takeoff']);
  assert.deepEqual(kinds('Hard 1581 clear to land runway 25 left'), ['land']);
  assert.deepEqual(kinds('Hard 1581 cancel takeoff clearance, I say again cancel takeoff'), ['stop']);
  assert.deepEqual(kinds('Hard 1581 cancel takeoff, not cleared for takeoff'), ['stop']);
  assert.deepEqual(kinds('Hard 1581 you are not cleared for takeoff'), []);
  assert.deepEqual(kinds('Hard 1581 you are not cleared to land'), []);
  assert.deepEqual(kinds('Hard 1581 continue approach'), ['approach']);
  assert.deepEqual(kinds('Hard 1581 cleared ILS approach runway 25 right'), ['approach']);
  assert.equal(understand('Hard 1581 go around, climb 3000 feet', me).items[0].kind, 'go-around');
  assert.match(item('Hard 1581 cleared to land runway 25', 'land').note, /not heard/);
  assert.equal(item('Hard 1581 cleared to land runway 15', 'land', 'IPPH').note, undefined);
});
test('flying', () => {
  assert.equal(item('Hard 1581 turn left heading two seven zero', 'heading').sign, '270°');
  assert.equal(item('Hard 1581 climb flight level one zero zero', 'level').sign, 'FL100');
  assert.equal(item('Hard 1581 descend to two thousand feet', 'level').sign, '2,000');
  assert.equal(item('Hard 1581 reduce speed 180 knots', 'speed').sign, '180 kt');
  assert.deepEqual(kinds('Hard 1581 maintain 180 knots'), ['speed']);
  assert.equal(item('Hard 1581 proceed direct Chilly', 'heading').sign, 'CHILY');
  assert.deepEqual(kinds('Hard 1581 fly runway heading'), ['heading']);
  assert.match(item('Hard 1581 squawk 4289', 'squawk').note, /misheard/);
});
test('handover and push', () => {
  const c = item('Hard 1581 contact Rockford Tower on one one eight decimal one', 'contact');
  assert.equal(c.sign, '118.1'); assert.match(c.do, /Rockford Tower/);
  assert.match(item('Hard 1581 contact tower', 'contact').note, /118\.100/);
  assert.deepEqual(kinds('Hard 1581 push and start approved facing west'), ['push']);
  assert.match(item('Hard 1581 taxi to gate 12 via Delta', 'taxi').do, /gate 12/);
  assert.deepEqual(findStation(normalise('Speedbird 12 Perth Ground good evening')), { icao: 'IPPH', position: 'GND' });
});
test('learning changes how it listens', () => {
  const p = newProfile(); const before = tuning(p).silence;
  for (let i = 0; i < 10; i++) learn(p, normalise('Hard 1581 taxi via Alpha runway 25 left'), { seconds: 4, pause: 1.1, level: 0.2 });
  assert.equal(p.ways.A, 10); assert.equal(p.rwys['25L'], 10);
  assert.ok(tuning(p).silence > before); assert.ok(tuning(p).pace > 60);
});
test('garbled frequency is never shown as real', () => {
  const c = item('Hard 1-5-8-1. Contact Rockford Tower on 1118 Decimal 1.', 'contact');
  assert.equal(c.sign, 'TWR'); assert.match(c.note, /not clear.*118\.100/);
});
test('a new call keeps unfinished steps that still matter', () => {
  const i = (t) => understand(t, me, { airport: 'IRFD' }).items, k = (a, b) => carryOver(i(a), i(b)).map((x) => x.kind);
  const taxi = 'Hard 1581 taxi runway 25R via Alpha, hold short runway 25C';
  assert.deepEqual(k(taxi, 'Hard 1581 contact Rockford Tower on 118.1'), ['taxi', 'hold']);
  assert.deepEqual(k(taxi, 'Hard 1581 runway 25R cleared for takeoff'), []);
  assert.deepEqual(k('Hard 1581 cleared to land runway 25R', 'Hard 1581 go around'), []);
  assert.deepEqual(k('Hard 1581 cleared to Perth squawk 4231', 'Hard 1581 push approved'), ['squawk']);
});
test('runways written as 25C work the same as 25 center', () => {
  const r = understand('Hard 1581, taxi to runway 25R via A, B, hold short of runway 25C.', me, { airport: 'IRFD' });
  assert.deepEqual(r.items.map((i) => [i.kind, i.sign]), [['taxi', '25R'], ['hold', '25C']]);
  assert.deepEqual(r.items[0].ways, ['A', 'B']);
});
test('wind is shown after the instruction', () => {
  assert.deepEqual(kinds('Hard 1-5-8-1, Wind 270-08, Runway 25-Right, cleared for takeoff.'), ['takeoff', 'info']);
});

/* Patterns from the ATC24 community pilot guide (atc24guides.pages.dev), reworded for this flight. */
const full = (x, a = 'IRFD') => understand(x, parseCallsign('EZY1581'), { airport: a });
test('replies copy the name ATC uses', () => {
  assert.match(full('Easy 1581, hold position').readback, /Easy 1581\.$/);
  assert.match(full('Hard 1581, hold position').readback, /Hard 1581\.$/);
  assert.equal(full('Easy fifteen eighty one, hold position').who, 'you');
});
test('full clearance, American style', () => {
  const r = full('Easy 1581, cleared to Tokyo via radar vectors, initial climb 2000ft., expect FL40 2 minutes after departure, departure frequency 124.850, squawk 2263.');
  assert.deepEqual(r.items.map((i) => i.sign), ['ITKO', '2,000', 'FL40', '124.850', '2263']);
  assert.equal(r.readback, 'Cleared to Tokyo via radar vectors, climb 2,000 feet, expect flight level 40 2 minutes after departure, departure frequency 124.850, squawk 2263, Easy 1581.');
});
test('full clearance, European style', () => {
  const r = full('Easy 1581, cleared Tokyo, radar vectors, Runway 25L. On departure, fly runway heading, climb 2000ft., Squawk 2263.');
  assert.deepEqual(r.items.map((i) => i.kind), ['clearance', 'info', 'heading', 'level', 'squawk']);
});
test('a wrong readback is corrected', () => {
  const r = full('Easy 1581, negative, confirm squawk 2263?');
  assert.ok(r.items[0].urgent); assert.equal(r.items[1].sign, '2263');
});
test('conditions are shown before the instruction', () => {
  const a = full('Easy 1581, after the Lufthansa A320 passes from left to right, continue taxi on A.');
  assert.deepEqual(a.items.map((i) => i.kind), ['wait', 'taxi']); assert.match(a.items[0].do, /A320 passes/); assert.deepEqual(a.items[1].ways, ['A']);
  const b = full('Easy 1581, behind the landing Airbus, line up runway 25L and wait.');
  assert.deepEqual(b.items.map((i) => i.kind), ['wait', 'lineup']);
  assert.ok(!full('Easy 1581, expect FL40 2 minutes after departure').items.some((i) => i.kind === 'wait'));
});
test('line up and takeoff in one call is a takeoff', () => {
  assert.deepEqual(full('Easy 1581, line up runway 25L, cleared for take-off, wind 290 degrees 10 knots').items.map((i) => i.kind), ['takeoff', 'info']);
});
test('taxi styles', () => {
  const a = full('Easy 1581, taxi to holding point A5, Runway 25L, via K, A.');
  assert.match(a.items[0].do, /holding point A5/); assert.deepEqual(a.items[0].ways, ['K', 'A']);
  const b = full('Easy 1581, Tokyo Ground, taxi A10, A, Stand 8.', 'ITKO');
  assert.deepEqual(b.items[0].ways, ['A10', 'A']); assert.match(b.items[0].do, /stand 8/);
  assert.match(full('Easy 1581, taxi to G3').items[0].do, /G3/);
});
test('centers', () => {
  const i = (x) => full(x).items[0];
  assert.match(i('Easy 1581, contact Rockford Center on 124.85').do, /Rockford Center on 124\.85/);
  assert.match(i('Easy 1581, contact Orenji Control on 132.3').do, /Orenji Center on 132\.3/);
  assert.match(i('Easy 1581, contact Barthelemy Center on 128.6').do, /Barthelemy Center/);
});
test('arrival', () => {
  const r = full('Easy 1581, Orenji Center radar contact, expect the ILS for Runway 31, turn left heading 360, descend to 2000ft., Tokyo QNH 1013.', 'ITKO');
  assert.equal(r.readback, 'Expecting runway 31, left heading 360, descend 2,000 feet, QNH 1013, Easy 1581.');
  assert.deepEqual(full('Easy 1581, turn left heading 290, cleared ILS Approach Runway 31, report once established.', 'ITKO').items.map((i) => i.kind), ['heading', 'approach', 'info']);
});
test('controller or pilot', () => {
  for (const x of ['American 1234, taxi to holding point A5 via K', 'American 1234, Rockford Tower, standby, traffic on final', 'Delta 1234, hold position']) assert.equal(whoSpeaks(normalise(x)), 'atc', x);
  for (const x of ['Cleared for takeoff 25L, American 1234.', 'Rockford Tower, American 1234, holding point A5.', 'Ground, American 1234, request taxi.', 'Rockford Ground, Delta 1234, stand 12, request push and start.']) assert.equal(whoSpeaks(normalise(x)), 'pilot', x);
});
test('digits heard as words', () => {
  assert.equal(normalise('squawk four to six one'), 'squawk 4261');
  assert.equal(normalise('descend to 2000 feet'), 'descend to 2000 feet');
});

import { advance, station, STEPS } from '../js/guide.js';
test('the guide follows a whole flight by listening', () => {
  let s = 'clearance'; const path = [];
  for (const x of ['cleared to Perth via radar vectors, initial climb 2000 feet, squawk 2263', 'push and start approved, face north', 'taxi to holding point A5, runway 25L, via K, A', 'contact Rockford Tower on 118.1',
    'runway 25L, line up and wait', 'wind 120 degrees 6 knots, runway 25L, cleared for takeoff', 'contact Rockford Center on 124.85', 'radar contact, turn right heading 360, climb FL40', 'contact Barthelemy Center on 128.6', 'contact Perth Center on 135.25',
    'expect the ILS for runway 29, descend to 2000 feet', 'cleared ILS approach runway 29, report established', 'contact Perth Tower on 127.4', 'continue approach', 'go around', 'contact Perth Center on 135.25',
    'cleared ILS approach runway 29', 'contact Perth Tower', 'runway 29, cleared to land', 'contact Perth Ground on 121.7', 'taxi A10, A, stand 8']) {
    s = advance(s, full(`Easy 1581, ${x}`).items, { speaking: { origin: 'IRFD', dest: 'IPPH' } }); path.push(s);
  }
  assert.deepEqual(path, ['push', 'taxi', 'hold', 'hold', 'lineup', 'climb', 'climb', 'cruise', 'cruise', 'arrive', 'final', 'final', 'land', 'land', 'around', 'arrive', 'final', 'land', 'vacate', 'park', 'done']);
});
test('who to call follows the top-down rule', () => {
  const on = (list) => (i, p) => list.includes(p);
  assert.equal(station('IRFD', 'GND', on(['GND', 'TWR'])).name, 'Rockford Ground');
  assert.equal(station('IRFD', 'GND', on(['TWR'])).name, 'Rockford Tower');
  assert.equal(station('ITKO', 'TWR', on(['CTR'])).name, 'Orenji Center');
  assert.ok(station('IRFD', 'GND', on([])).offline);
  assert.match(station('IRFD', 'GND').tip, /Call Tower/);
});

test('the station heard is the one speaking, not one mentioned', () => {
  const st = (x) => findStation(normalise(x));
  assert.equal(st('Easy 1581, Rockford Tower, standby').icao, 'IRFD');
  assert.equal(st('Easy 1581, contact Perth Tower on 127.4'), null);
  assert.equal(st('Easy 1581, cleared to Perth via radar vectors, expect flight level 40, 2 minutes off to departure, departure frequency 124.85'), null);
  assert.match(full('Easy 1581, expect flight level 40, 2 minutes off to departure').items[0].do, /2 minutes after takeoff/);
});

test('a pushback restarts the guide, and the old tower does not count as arriving', () => {
  const sp = { from: 'IRFD', origin: 'IRFD', dest: 'IPPH' }, go = (s, x) => advance(s, full(`Easy 1581, ${x}`).items, { speaking: sp });
  assert.equal(go('done', 'push and start approved'), 'taxi');
  assert.equal(go('climb', 'contact Rockford Tower on 118.1'), 'climb');
});

import { centersOn, stopsOn, light, enough, isQuiet, follow, newFollow, stationKey, areaAt, spot } from '../js/trip.js';
import { arrivedAt } from '../js/guide.js';
import { AIRPORTS, centerOf } from '../js/data.js';
import { suggestRoute } from '../js/map.js';
test('every airport on the chart sits in the area of its own Center', () => {
  for (const icao of Object.keys(AIRPORTS)) if (spot(icao) && centerOf(icao)) assert.equal(areaAt(spot(icao)), centerOf(icao).code, icao);
});
test('the Centers along a route, in order', () => {
  assert.deepEqual(centersOn('IRFD', [], 'IPPH'), ['IRCC', 'IBCC', 'IPCC']);
  assert.deepEqual(centersOn('ITKO', ['INDEX'], 'ILAR'), ['IOCC', 'IBCC', 'IRCC', 'ICCC']); // passing Rockford
  assert.deepEqual(centersOn('IRFD', [], 'IMLR'), ['IRCC']);
  assert.deepEqual(stopsOn({ from: 'IRFD', to: 'IPPH' }).map((s) => s.key), ['IRFD', 'IRCC', 'IBCC', 'IPCC', 'IPPH']);
  assert.deepEqual(stopsOn({ from: 'IRFD', to: 'IPPH' }, ['IZCC']).map((s) => s.key), ['IRFD', 'IRCC', 'IBCC', 'IZCC', 'IPCC', 'IPPH']);
  for (const a of Object.keys(AIRPORTS)) for (const b of Object.keys(AIRPORTS)) if (a !== b) { const s = stopsOn({ from: a, to: b }); assert.ok(s.length >= 2 && s.every((x) => x.name && AIRPORTS[x.icao])); for (const n of suggestRoute(a, b)) assert.ok(spot(n)); }
});
test('red, yellow, green', () => {
  const p = newProfile(), on = { here: true, listening: true }, off = { here: true, listening: false };
  assert.equal(light(p, off), 'red'); assert.equal(light(p, on), 'yellow');
  p.secs = 60; assert.ok(isQuiet(p)); assert.equal(light(p, on), 'yellow');       // a silent minute proves nothing
  p.lines = 1; assert.equal(light(p, on), 'green'); assert.equal(light(p, off), 'red');
  const q = { ...newProfile(), secs: 25, lines: 4, speech: 15 }; assert.ok(enough(q)); // heard plenty, so no need to wait
});
test('follows a change of frequency', () => {
  const keys = ['IRFD', 'IRCC', 'IBCC', 'IPCC', 'IPPH'], cs = parseCallsign('EZY1581');
  const run = (lines) => { const f = newFollow(); let at = 'IRFD', now = 0; return lines.map(([x, gap = 5]) => { now += gap * 1000; const r = understand(x, cs, { airport: 'IRFD' });
    const sent = r.who === 'you' ? r.items.find((i) => i.kind === 'contact')?.station : null;
    at = follow(f, { at, keys, heard: stationKey(r.station), sentTo: stationKey(sent), atc: r.speaker === 'atc', now }) || at; return at; }); };
  assert.deepEqual(run([['Easy 1581, contact Rockford Center on 124.85'], ['Easy 1581, Rockford Center, radar contact']]), ['IRFD', 'IRCC']);
  assert.deepEqual(run([['Easy 1581, contact Rockford Tower on 118.1'], ['Easy 1581, Rockford Tower, line up and wait']]), ['IRFD', 'IRFD']);
  assert.deepEqual(run([['Delta 1234, contact Rockford Center on 124.85'], ['Delta 1234, hold position', 60]]), ['IRFD', 'IRFD']); // not for you
  assert.deepEqual(run([['Easy 1581, contact Rockford Center on 124.85'], ['Delta 1234, hold position', 5], ['Delta 1234, turn left heading 270', 30]]), ['IRFD', 'IRFD', 'IRCC']); // Center never said its name
  assert.deepEqual(run([['Perth Center, American 1234, flight level 40'], ['Perth Center, Delta 12, flight level 60']]), ['IRFD', 'IPCC']); // two mentions
  assert.deepEqual(run([['Rockford Center, American 1234, passing 1200 feet for 2000 feet']]), ['IRCC']); // another pilot calling in gives it away
});
test('arriving on a frequency moves the guide only when flying', () => {
  const t = { from: 'IRFD', to: 'IPPH' };
  assert.equal(arrivedAt('clearance', { key: 'IPPH', ...t }), 'clearance');
  assert.equal(arrivedAt('climb', { key: 'IBCC', ...t }), 'cruise');
  assert.equal(arrivedAt('cruise', { key: 'IPCC', ...t }), 'arrive');
  assert.equal(arrivedAt('final', { key: 'IPPH', ...t }), 'land');
});

test('a misheard Center is found by its frequency', () => {
  const i = full('Easy 1581, contact Barfelomie Center on 128 decimal 6').items[0];
  assert.match(i.do, /Barthelemy Center on 128\.6/); assert.equal(stationKey(i.station), 'IBCC');
  const j = full('Easy 1581, contact Blorbington Center').items[0];
  assert.match(j.do, /the next Center/); assert.equal(stationKey(j.station), null);
  const f = { ...newFollow(), expect: 'IBCC', since: 0 };
  assert.equal(follow(f, { at: 'IRCC', keys: ['IRFD', 'IRCC', 'IBCC'], heard: null, sentTo: null, atc: true, someCenter: true, now: 5000 }), 'IBCC');
});
test('takeoff is not left to do once airborne', () => {
  const i = (x) => full(`Easy 1581, ${x}`).items;
  assert.deepEqual(carryOver(i('runway 25L, cleared for takeoff'), i('turn right heading 030')).map((x) => x.kind), []);
  assert.deepEqual(carryOver(i('runway 25L, cleared for takeoff'), i('contact Rockford Center on 124.85')).map((x) => x.kind), []);
});

import { readFileSync } from 'node:fs';
import { version, stamp } from '../version.mjs';
test('index.html carries the current version', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(html, stamp(html, version()), 'run: node version.mjs');
});
