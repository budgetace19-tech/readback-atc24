import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCallsign } from '../js/atc.js';
import { findMe, maybeMe, where, freeStand, moveOn, readAtis, readPlan, isMyPlan } from '../js/me.js';
import { GROUND } from '../js/stands.js';
import { AIRPORTS } from '../js/data.js';
const plane = (o) => ({ callsign: 'Belta-3945', pilot: 'Some_Pilot', x: 0, y: 0, ground: true, knots: 0, speed: 0, ...o });
const stand = (icao, n) => { const s = GROUND[icao].stands.find((x) => x[0] === n); return { x: s[1], y: s[2] }; };
const trip = { from: 'IRFD', to: 'ITKO' };

test('every stand is at its own airport', () => {
  for (const [icao, g] of Object.entries(GROUND)) for (const [n, x, y] of [...g.stands, ...g.ways]) assert.ok(Math.hypot(x - AIRPORTS[icao].x, y - AIRPORTS[icao].y) < 4500, `${icao} ${n}`);
  for (const i of ['IRFD', 'ITKO', 'IPPH', 'IZOL', 'ILAR', 'IPAP', 'IKFL', 'IMLR', 'ISAU']) assert.ok(GROUND[i].stands.length >= 4, i);
});
test('finds you by callsign, then by Roblox name', () => {
  const all = [plane(), plane({ callsign: 'Cafey-3382', pilot: 'Other' })];
  assert.equal(findMe(all, parseCallsign('Delta 3945'), '').callsign, 'Belta-3945');
  assert.equal(findMe(all, parseCallsign('EZY1'), 'some_pilot').callsign, 'Belta-3945');
  assert.equal(findMe(all, parseCallsign('EZY1'), ''), null);
  assert.deepEqual(maybeMe(all, parseCallsign('EZY3382')).map((p) => p.callsign), ['Cafey-3382']);
});
test('a plane really parked in the game is on the right stand', () => {
  const w = where(plane({ x: -8807, y: -32619 })); // Belta-3945, seen live on 10 December
  assert.equal(w.stand, '7'); assert.equal(w.text, 'Stand 7, Tokyo'); assert.equal(w.sure, true);
});
test('taxiing is not parked', () => { const w = where(plane({ ...stand('IRFD', '12'), knots: 15 })); assert.equal(w.stand, ''); assert.match(w.text, /Taxiing|On the ground/); });
test('an empty stand is offered, not a taken one', () => {
  const me = where(plane(stand('ITKO', '7')));
  assert.notEqual(freeStand('ITKO', [plane(stand('ITKO', '7'))], me), '7');
  assert.equal(freeStand('ITKO', [], me), '7'); assert.equal(freeStand('IBTH', [], null), '');
});
test('the guide follows the plane', () => {
  const parked = where(plane(stand('IRFD', '12'))), rolling = { ...parked, stand: '', speed: 5 }, fast = { ...rolling, speed: 18 };
  const up = where(plane({ x: -2208, y: 22039, ground: false, speed: 160 })), far = where(plane({ x: -4000, y: 0, ground: false })), near = where(plane({ x: -7084, y: -20000, ground: false })), down = where(plane({ x: -7084, y: -31443, knots: 40 }));
  assert.equal(moveOn('clearance', null, parked, trip), 'clearance');
  assert.equal(moveOn('push', parked, rolling, trip), 'taxi');
  assert.equal(moveOn('taxi', rolling, fast, trip), 'hold');
  assert.equal(moveOn('lineup', fast, up, trip), 'climb');
  assert.equal(moveOn('clearance', null, far, trip), 'cruise');
  assert.equal(moveOn('cruise', far, near, trip), 'arrive');
  assert.equal(moveOn('land', near, down, trip), 'vacate');
  assert.equal(moveOn('park', down, where(plane(stand('ITKO', '7'))), trip), 'done');
  assert.equal(moveOn('cruise', near, near, trip), 'cruise', 'going Back must stick');
});
test('ATIS', () => {
  const a = readAtis({ letter: 'O', content: 'IPPH ATIS INFO O TIME 2324Z\nDEP RWY 33 ARR RWY 29\n286/15 9999 OVC028 18/17 Q1013\nTRANSITION LEVEL 030' });
  assert.deepEqual([a.letter, a.dep, a.arr, a.wind, a.pressure], ['O', '33', '29', 'wind 286° at 15', 'QNH 1013']);
  const b = readAtis({ letter: 'Q', content: 'DEP RWY 25L ARR RWY 25L\n002/00 9999 OVC010 00/00 A2992' });
  assert.deepEqual([b.dep, b.arr, b.wind, b.pressure], ['25L', '25L', 'calm wind', 'altimeter 29.92']);
});
test('a filed flight plan', () => {
  const d = { robloxName: 'Some_Pilot', callsign: 'Delta 3977', realcallsign: 'Belta 3977', aircraft: 'A330', flightrules: 'IFR', departing: 'IRFD', arriving: 'ITKO', route: 'Radar Vector', flightlevel: '040' };
  assert.deepEqual(readPlan(d), { call: 'Delta 3977', from: 'IRFD', to: 'ITKO', rules: 'IFR', level: '040', type: 'Airbus A330', route: '' });
  assert.equal(isMyPlan(d, parseCallsign('Belta 3977'), ''), true); assert.equal(isMyPlan(d, parseCallsign('EZY1'), 'some_pilot'), true);
  assert.equal(isMyPlan(d, parseCallsign('Belta 3977'), 'someone_else'), false); assert.equal(readPlan({ ...d, arriving: 'IRFD' }), null);
});
test('a radio callsign that differs from the one in the game', () => {
  const d = { robloxName: 'Some_Pilot', callsign: 'Lufthansa 164', realcallsign: 'lifthansa 6283', aircraft: 'Concorde', flightrules: 'IFR', departing: 'IPPH', arriving: 'ITKO', route: 'N/A', flightlevel: '040' };
  const p = readPlan(d); assert.equal(p.call, 'Lufthansa 164'); assert.equal(p.type, 'Concorde'); assert.equal(p.route, '');
  assert.equal(isMyPlan(d, parseCallsign('Lifthansa 6283'), ''), true);
  assert.equal(findMe([plane({ callsign: 'Lifthansa-6283' })], parseCallsign(p.call), d.robloxName).callsign, 'Lifthansa-6283');
});
