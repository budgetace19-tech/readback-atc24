import test from 'node:test';
import assert from 'node:assert/strict';
import { normalise, parseCallsign, understand, learn, newProfile, tuning, findStation, carryOver } from '../js/atc.js';
const me = parseCallsign('EZY1581');
const kinds = (t, a = 'IRFD') => understand(t, me, { airport: a }).items.map((i) => i.kind);
const item = (t, k, a = 'IRFD') => understand(t, me, { airport: a }).items.find((i) => i.kind === k);

test('callsign forms are the same flight', () => {
  for (const c of ['EZY1581', 'HARD1581', 'hard 1581', 'Hard-1581']) { const p = parseCallsign(c); assert.equal(p.written, 'EZY1581'); assert.equal(p.spoken, 'Hard 1581'); }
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
  assert.match(r.readback, /^Taxi runway 25 right via A, B2, C, hold short runway 25 center, Hard 1581\.$/);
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
  assert.deepEqual(k('Hard 1581 cleared to Perth squawk 4231', 'Hard 1581 push approved'), ['clearance', 'squawk']);
});
test('runways written as 25C work the same as 25 center', () => {
  const r = understand('Hard 1581, taxi to runway 25R via A, B, hold short of runway 25C.', me, { airport: 'IRFD' });
  assert.deepEqual(r.items.map((i) => [i.kind, i.sign]), [['taxi', '25R'], ['hold', '25C']]);
  assert.deepEqual(r.items[0].ways, ['A', 'B']);
});
test('wind is shown after the instruction', () => {
  assert.deepEqual(kinds('Hard 1-5-8-1, Wind 270-08, Runway 25-Right, cleared for takeoff.'), ['takeoff', 'info']);
});
