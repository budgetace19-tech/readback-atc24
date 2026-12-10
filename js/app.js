import { CONFIG, IS_LOCAL } from '../config.js';
import { AIRPORTS, AIRCRAFT, POSITIONS, centerOf } from './data.js';
import { FIXES } from './fixes.js';
import { parseCallsign, understand, learn, carryOver, newProfile, tuning } from './atc.js';
import { finishSignIn, signIn, signOut, returnUrl } from './discord.js';
import { Listener } from './listener.js';
import { app, hasLive, live, refreshPlanes, refreshAtc, controllersAt, nearest } from './live.js';
import { findMe, maybeMe, where, freeStand, hasStands, moveOn, readPlan, isMyPlan } from './me.js';
import { pop, popsOn, setPops } from './notify.js';
import { STEPS, MAIN, advance, station, centerStation, arrivedAt } from './guide.js';
import { stopsOn, light, enough, progress, isQuiet, follow, newFollow, stationKey, spot, MINUTE } from './trip.js';
import { FlightMap, suggestRoute } from './map.js';

const KEEP_HOURS = 6;
const $ = (id) => document.getElementById(id);
/** Builds an element. Text is always set as text, never as HTML. */
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v === undefined || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false && x !== '')); return e;
};
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } };
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const place = (icao) => AIRPORTS[icao]?.name || icao;

let user = null, cs = null, view = '', listening = false, starting = false, lastSound = 0, started = 0, current = null, lastMine = 0, show = 'all', picked = null;
let flight = { call: '', from: 'IRFD', to: 'IPPH', type: '', rules: 'IFR', level: '', route: '', pilot: '', ...load('rb.flight', {}) };
let hearing = flight.from, following = newFollow(), extra = []; // which controller's voice channel we are in: an airport or a Center
const stops = () => stopsOn(flight, extra);
const stopName = (k) => stops().find((s) => s.key === k)?.name || place(k);
const log = [];
const freshGuide = () => ({ step: 'clearance', stand: '', atis: '', point: '', atisTo: '', exit: '', standTo: '', climb: '', depRwy: '', arrRwy: '' });
let guide = { ...freshGuide(), ...load('rb.guide', {}) }, beforePractice = null;
const keepGuide = () => { if (!beforePractice) save('rb.guide', guide); };
let profiles = load('rb.profiles', {});
for (const [k, p] of Object.entries(profiles)) if (Date.now() - p.at > KEEP_HOURS * 36e5) delete profiles[k];
const profile = (icao) => (profiles[icao] ??= newProfile());
/** Your plane in the live data, and where it is. */
let here = null, hereFor = '', lastCall = 0;
const mine = () => findMe(live.planes, cs, flight.pilot);
const lightOf = (k) => light(profile(k), { here: k === hearing, listening });
const WORD = { red: 'Not ready', yellow: 'Working', green: 'Ready' };
const lamp = (c, word = WORD[c]) => h('span', { class: `lamp ${c}` }, word);
/** Changes which controller we are listening to. */
function tuneTo(key) { hearing = key; following = newFollow(); tune(); }

/* ---------- screens ---------- */
function go(v) {
  view = v;
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== `v-${v}`;
  const inside = ['live', 'plan', 'eye'].includes(v);
  $('tabs').hidden = !inside; $('account').hidden = !user;
  for (const b of $('tabs').children) { if (b.dataset.view === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  if (user) $('who').replaceChildren(...[user.picture && h('img', { src: user.picture, alt: '' }), h('span', {}, user.name)].filter(Boolean));
  if (v === 'start') { $('s-call').value = flight.call; $('s-from').value = flight.from; $('s-to').value = flight.to; $('s-pilot').value = flight.pilot; hearCall(); findMeNow(); }
  if (v === 'live') drawLive();
  if (v === 'plan') openPlan();
  if (v === 'eye') openEye();
  scrollTo(0, 0);
}
$('tabs').addEventListener('click', (e) => e.target.dataset.view && go(e.target.dataset.view));
for (const s of document.querySelectorAll('select.airports')) s.append(...Object.entries(AIRPORTS).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([k, a]) => h('option', { value: k }, `${a.name} (${k})`)));

/* ---------- sign in ---------- */
$('signin').addEventListener('click', async () => {
  if (!CONFIG.discordClientId) { $('signin-msg').textContent = `Discord sign-in is not set up yet. Add your Discord Client ID to config.js, and add ${returnUrl()} as a redirect in the Discord Developer Portal.`; return; }
  try { await signIn(); } catch { $('signin-msg').textContent = 'Discord sign-in could not start. Open this site over https and try again.'; }
});
$('preview').addEventListener('click', () => enter({ name: 'Preview' }));
$('signout').addEventListener('click', () => { stopListening(); signOut(); user = null; go('signin'); });
function enter(u) { user = u; cs = parseCallsign(flight.call); go(cs ? 'live' : 'start'); }

/* ---------- callsign and airports ---------- */
function hearCall() {
  const c = parseCallsign($('s-call').value);
  $('s-hear').textContent = c ? (c.known ? (c.game !== c.radio ? `ATC may say “${c.radio} ${c.number}” or “${c.game} ${c.number}”. I listen for both.` : `ATC will say “${c.spoken}”.`) : `ATC will say “${c.spoken}”.`) : 'Type it either way: EZY1581 or HARD1581.';
  return c;
}
/** Looks the Roblox name up in the game and fills in the rest. */
let looked = 0;
async function findMeNow() {
  const name = $('s-pilot').value.trim(), msg = $('s-found'); $('s-find').hidden = !hasLive; if (!hasLive) return;
  if (!name) { msg.textContent = 'With this I can find your flight by myself.'; return; }
  const turn = ++looked; if (Date.now() - live.at > 8000) { msg.textContent = 'Looking for you in the game.'; await refreshPlanes(); }
  if (turn !== looked) return;
  const p = findMe(live.planes, null, name), w = where(p);
  if (!p) { msg.textContent = live.error || `${name} is not flying right now. Type your callsign, or join the game and try again.`; return; }
  $('s-call').value = p.callsign.replace('-', ' '); hearCall(); flight.type = p.type;
  if (w.at && !w.air) { if ($('s-to').value === w.icao) $('s-to').value = $('s-from').value; $('s-from').value = w.icao; }
  msg.textContent = `Found you: ${p.callsign.replace('-', ' ')}, ${p.type}. ${w.text}.`;
}
$('s-find-btn').addEventListener('click', () => { live.at = 0; findMeNow(); });
$('s-pilot').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); live.at = 0; findMeNow(); } });
$('s-call').addEventListener('input', () => { hearCall(); $('s-msg').textContent = ''; });
$('start-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const c = hearCall();
  if (!c) { $('s-msg').textContent = 'Enter an airline and a number, like EZY1581.'; $('s-call').focus(); return; }
  if ($('s-from').value === $('s-to').value) { $('s-msg').textContent = 'Pick two different airports.'; return; }
  setFlight({ call: c.spoken, from: $('s-from').value, to: $('s-to').value, pilot: $('s-pilot').value.trim() }); go('live'); poll();
});
$('edit-flight').addEventListener('click', () => go('start'));
function setFlight(f) {
  if ((f.from && f.from !== flight.from) || (f.to && f.to !== flight.to)) { if (f.route === undefined) f.route = ''; hearing = f.from || flight.from; following = newFollow(); extra = []; guide = freshGuide(); beforePractice = null; keepGuide(); }
  if (f.call && f.call !== flight.call) { current = null; here = null; }
  flight = { ...flight, ...f }; cs = parseCallsign(flight.call); save('rb.flight', flight);
  if (!stops().some((s) => s.key === hearing)) hearing = flight.from;
}
function whereAmI() {
  const w = where(mine()); if (w) return [w.text, w.at ? `${w.icao}, from your plane` : `Nearest airport: ${place(w.icao)}`];
  const s = stops().find((x) => x.key === hearing); return [stopName(hearing), s?.freq ? `${hearing}, frequency ${s.freq}` : hearing];
}

/* ---------- live ATC ---------- */
const listener = new Listener({
  text: (text, info) => handle(text, info),
  level: (v) => { $('meter').firstElementChild.style.width = `${Math.min(100, v * 500)}%`; if (v > 0.006) lastSound = Date.now(); },
  progress: (a, b) => say(`Downloading the speech model: ${Math.round(a / 1e6)} of ${Math.round(b / 1e6)} MB`),
  ready: () => say(''), busy: () => {},
  ended: () => { listening = false; say(app ? 'I cannot hear this computer. Check the sound permission for Readback, then press Start listening. On a Mac it is in System Settings, Privacy & Security, Screen & System Audio Recording.' : 'Sharing stopped. Press Start listening to carry on.', true); drawLive(); },
  error: (m) => say(m, true),
});
function say(t, bad) { $('l-msg').textContent = t; $('l-msg').classList.toggle('bad', !!bad); }
const tune = () => { const t = tuning(profile(hearing)); listener.splitter.silence = t.silence; listener.splitter.minLevel = t.floor; };

/** Takes one heard line, learns from it, and updates the screen. */
function handle(text, info = {}) {
  const near = () => stops().find((s) => s.key === hearing)?.icao || flight.from;
  let r = understand(text, cs, { airport: near() });
  if (!info.practice && !info.file) {
    const sent = r.who === 'you' ? r.items.find((i) => i.kind === 'contact')?.station : null, key = stationKey(sent);
    if (key && sent.pos === 'CTR' && !stops().some((s) => s.key === key)) extra.push(key);
    const heard = stationKey(r.station), moved = follow(following, { at: hearing, keys: stops().map((s) => s.key), heard, sentTo: key, atc: r.speaker === 'atc', someCenter: /\b[a-z]+ (?:center|control)\b/.test(r.canon) && !/\b(?:contact|monitor)\b.*\b(?:center|control)\b/.test(r.canon), now: Date.now() });
    if (moved) {
      if (!stops().some((s) => s.key === moved) && r.station?.position === 'CTR') extra.push(moved);
      if (stops().some((s) => s.key === moved)) {
        const keep = following.expect && { ...following }; tuneTo(moved); if (keep) following = keep;
        if (current) { current.earlier = current.earlier.filter((i) => i.kind !== 'contact'); current.items.forEach((i, n) => i.kind === 'contact' && current.done.add(n)); } // you have changed channel, so that step is done
        if (r.station?.position === 'CTR' || moved.endsWith('CC')) guide.center = moved;
        guide.step = arrivedAt(guide.step, { key: moved, from: flight.from, to: flight.to }); keepGuide();
        say(`You are now on ${stopName(moved)}. If that is wrong, pick the right one below.`);
        r = understand(text, cs, { airport: near() }); drawTop();
      }
    }
  }
  const at = hearing;
  // ATC often pauses after your callsign. Treat the next few seconds as still for you.
  if (r.who === 'none' && r.items.length && Date.now() - lastMine < 8000) { r.who = 'you'; r.followOn = true; }
  const prof = profile(at), prior = log.at(-1);
  if (r.speaker === 'pilot' && !info.practice && !info.file) {
    prof.pilots = (prof.pilots || 0) + 1;
    // Another pilot answering ATC: keep the exchange as an example of how people talk back here.
    if (prior?.speaker === 'atc' && Date.now() - prior.time < 20000 && r.canon.split(' ').length > 4) prof.replies = [...(prof.replies || []), text].slice(-4);
    save('rb.profiles', profiles);
  } else if (info.seconds && !info.file) { learn(prof, r.canon, info); save('rb.profiles', profiles); tune(); }
  lastMine = r.who === 'you' && !r.items.length ? Date.now() : 0;
  log.push({ ...r, time: new Date(), practice: info.practice }); if (log.length > 200) log.shift();
  if ((r.who === 'you' || r.who === 'maybe') && r.items.length) {
    const left = current ? carryOver([...current.earlier, ...current.items.filter((_, i) => !current.done.has(i))], r.items) : [];
    current = { earlier: r.who === 'you' ? left : current ? [...current.earlier, ...current.items.filter((_, i) => !current.done.has(i) )].filter((i) => i.kind !== 'info').slice(-4) : [], ...r, done: new Set(), practice: info.practice };
  }
  const stepWas = guide.step;
  if (r.who === 'you' && r.items.length) {
    if ((info.practice || info.file) && !beforePractice) beforePractice = { ...guide };
    for (const it of r.items) {
      if (it.kind === 'level' && guide.step !== 'cruise') guide.climb = it.say.replace(/^\w+ /, '');
      if (it.signType === 'runway' && ['taxi', 'lineup', 'takeoff', 'info'].includes(it.kind) && MAIN.findIndex((s) => s.id === guide.step) < 6) guide.depRwy = it.sign;
      if (it.signType === 'runway' && ['approach', 'land', 'info'].includes(it.kind) && MAIN.findIndex((s) => s.id === guide.step) >= 5) guide.arrRwy = it.sign;
      if (it.kind === 'contact' && it.station?.pos === 'CTR') guide.center = stationKey(it.station);
      const hp = /holding point ([A-Z]\d{0,2})/.exec(it.do); if (hp) guide.point = hp[1];
      const st = /stand (\w+)/.exec(it.do); if (st) guide.standTo = st[1];
    }
    guide.step = advance(guide.step, r.items, { speaking: { from: flight.from, origin: centerOf(flight.from)?.airports[0], dest: centerOf(flight.to)?.airports[0] } }); keepGuide();
  }
  if (r.items.some((i) => i.kind === 'disregard') && r.who === 'you') current = null;
  if (!info.file && r.items.length && (r.who === 'you' || r.who === 'maybe')) {
    lastCall = Date.now();
    pop({ title: r.who === 'you' ? 'ATC is talking to you' : 'This may be for you', todo: r.items.map((i) => (/[.!?]$/.test(i.do) ? i.do : `${i.do}.`)).join(' '), say: r.readback || '' });
    if (guide.step !== stepWas) popStep(11000);
  }
  drawNow(); drawLog(); drawLearn();
}

/* ---------- what to do next ---------- */
const spokenRwy = (r) => (r ? r.replace('L', ' left').replace('R', ' right').replace('C', ' center') : '');
const NATO = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey X-ray Yankee Zulu'.split(' ');
const say1 = (v) => String(v || '').trim().toUpperCase().replace(/[A-Z]/g, (c) => `${NATO[c.charCodeAt(0) - 65]} `).trim();
const staffed = (icao, pos) => (live.controllers.length ? (pos === 'CTR' ? live.controllers.some((c) => c.airport === centerOf(icao)?.code && c.holder) : live.controllers.some((c) => c.airport === icao && c.position === pos && c.holder)) : undefined);
const FILLS = { type: 'Aircraft', stand: 'Your stand', atis: 'ATIS letter', point: 'Holding point', atisTo: 'Arrival ATIS letter', exit: 'Taxiway you are on', standTo: 'Stand you want' };
/** Everything the current step needs: who to call, and what is already known. */
function facts() {
  const s = STEPS.find((x) => x.id === guide.step) || STEPS[0], i = MAIN.indexOf(s), side = flight[s.at[0]], centers = stops().filter((x) => x.freq).map((x) => x.key);
  const st = s.id === 'cruise' ? centerStation(centers.includes(guide.center) && guide.center !== centers[0] ? guide.center : centers[1] || centers[0]) : station(side, s.at[1], staffed);
  // Filled in from your plane and the ATIS. Anything you type yourself wins.
  const w = where(mine()), home = w && w.at && !w.air && w.icao === flight.from, away = w && w.at && !w.air && w.icao === flight.to;
  const auto = { atis: live.atis[flight.from]?.letter, atisTo: live.atis[flight.to]?.letter, stand: home && w.sure && /^\d/.test(w.stand) ? w.stand : '', point: home && w.speed < 4 && /\d/.test(w.way) ? w.way : '',
    exit: away ? w.way : '', standTo: i >= 9 ? freeStand(flight.to, live.planes, w) : '' };
  const f = { st, cs: cs.spoken, toName: place(flight.to), type: flight.type || mine()?.type || '', rules: flight.rules, level: flight.level, climb: guide.climb, apron: !hasStands(flight.from), apronTo: !hasStands(flight.to),
    stand: say1(guide.stand || auto.stand), atis: say1(guide.atis || auto.atis), atisTo: say1(guide.atisTo || auto.atisTo), point: say1(guide.point || auto.point), exit: say1(guide.exit || auto.exit), standTo: say1(guide.standTo || auto.standTo),
    depRwy: spokenRwy(guide.depRwy || live.atis[flight.from]?.dep?.split(' ')[0] || AIRPORTS[flight.from].runways[0]), arrRwy: spokenRwy(guide.arrRwy || live.atis[flight.to]?.arr?.split(' ')[0] || AIRPORTS[flight.to].runways[0]) };
  return { s, i, side, st, auto, f };
}
/** A pop-up for the step you are now on. */
function popStep(after = 0) {
  if (!cs) return;
  const { s, f, st } = facts(), freq = /[\d.]{6,}$/.exec(st.channel)?.[0];
  pop({ title: `Next: ${s.title}`, todo: s.say ? `Call ${st.name}${freq ? ` on ${freq}` : ''}.` : s.how, say: s.say ? s.say(f).replace(/[[\]]/g, '') : '' }, after);
}
function drawNext() {
  if (!cs) return;
  const { s, i, side, st, auto, f } = facts();
  // With no Ground or Tower, Center may be covering the airport: then its light is the one that matters.
  const key = hearing === centerOf(side)?.code && s.at[1] !== 'CTR' ? hearing : st.key, c = key && lightOf(key);
  const focus = document.activeElement?.id;
  const phrase = () => h('p', {}, s.say(f).split(/(\[[^\]]+\])/).map((t) => (t[0] === '[' ? h('mark', {}, t.slice(1, -1)) : t)));
  const go1 = (id) => () => { guide.step = id; keepGuide(); drawNext(); $('next').scrollIntoView({ block: 'nearest' }); };
  $('next').replaceChildren(
    h('div', { class: 'next-head' }, h('h2', { id: 'next-h' }, 'What to do next'), h('span', {}, i < 0 ? 'Extra step' : `Step ${i + 1} of ${MAIN.length}`)),
    h('div', { class: 'track', 'aria-hidden': 'true' }, MAIN.map((_, n) => h('i', { class: n < i ? 'past' : n === i ? 'here' : '' }))),
    h('h3', {}, s.title), h('p', { class: 'how' }, s.how),
    s.say && c !== 'green' && (i === 0 || key !== hearing) ? h('p', { class: 'status' }, lamp(c), h('span', {}, i === 0 ? 'Wait for the green light before you call.' : `You are not on ${st.name} yet. Change voice channel when ATC tells you.`)) : '',
    s.say ? h('div', { class: 'phrase' }, h('span', {}, 'Say this'), phrase()) : '',
    s.needs ? h('div', { class: 'fills' }, s.needs.filter((k) => !(k === 'stand' && f.apron) && !(k === 'standTo' && f.apronTo)).map((k) => { const el = h('input', { id: `fill-${k}`, autocomplete: 'off', placeholder: auto[k] || '', maxlength: k === 'type' ? 30 : 4, list: k === 'type' ? 'types' : undefined, onchange: (e) => { const v = e.target.value.trim(); if (k === 'type') setFlight({ type: v }); else { guide[k] = v; keepGuide(); } setTimeout(drawNext); } }); el.value = k === 'type' ? flight.type || mine()?.type || '' : guide[k]; return h('div', {}, h('label', { for: `fill-${k}` }, FILLS[k]), el); })) : '',
    s.hear ? h('div', { class: 'expect' }, h('span', {}, 'ATC will say something like'), h('p', {}, s.hear(f))) : '',
    s.say ? h('p', { class: 'small' }, `Voice channel: ${st.channel}. ${st.offline ? 'Nobody is on duty there right now.' : st.covering ? `${st.name} is covering for the controller below.` : st.tip}`) : '',
    h('div', { class: 'controls' }, i > 0 ? h('button', { class: 'btn quiet', onclick: go1(MAIN[i - 1].id) }, 'Back') : '',
      i < 0 ? h('button', { class: 'btn quiet', onclick: go1('arrive') }, 'Next step') : i < MAIN.length - 1 ? h('button', { class: 'btn quiet', onclick: go1(MAIN[i + 1].id) }, 'Next step') : h('button', { class: 'btn quiet', onclick: () => { guide = freshGuide(); keepGuide(); current = null; drawLive(); } }, 'Start a new flight')));
  if (focus?.startsWith('fill-')) $(focus)?.focus();
}

function drawNow() {
  if (!document.activeElement?.id?.startsWith('fill-')) drawNext();
  const box = $('now'), p = profile(hearing), c = lightOf(hearing), name = stopName(hearing);
  if (current) {
    box.className = 'now';
    const signs = { runway: 'rwy', taxiway: 'twy' };
    box.replaceChildren(
      h('div', { class: 'now-head' }, h('h2', {}, 'Do this now'), lamp(c), h('button', { class: 'link', onclick: () => { current = null; drawNow(); } }, 'Clear')),
      current.who === 'maybe' ? h('p', { class: 'warn' }, `This may not be for you. I heard “${current.heard}”. Ask ATC to say again.`) : '',
      !enough(p) && !current.practice ? h('p', { class: 'warn' }, `I am still learning ${name}, so check this against what you heard.`) : '',
      h('ol', { class: 'steps' }, current.items.map((it, i) => h('li', { class: `step${it.urgent ? ' urgent' : ''}${current.done.has(i) ? ' done' : ''}` },
        it.sign ? h('span', { class: `sign lead ${signs[it.signType] || 'info'}${it.sign.length > 4 ? ' long' : ''}` }, it.sign) : h('span', { class: 'sign none' }),
        h('div', {}, h('p', { class: 'do' }, it.do), it.ways?.length ? h('div', { class: 'ways', 'aria-hidden': 'true' }, it.ways.map((w) => h('span', { class: 'sign twy' }, w))) : '', it.note ? h('p', { class: 'note' }, it.note) : ''),
        h('button', { class: 'tick', 'aria-label': `Done: ${it.do}`, 'aria-pressed': String(current.done.has(i)), onclick: () => { current.done.has(i) ? current.done.delete(i) : current.done.add(i); drawNow(); } }, '✓')))),
      current.readback ? h('div', { class: 'say' }, h('span', {}, 'Say back to ATC'), h('p', {}, current.readback)) : '',
      current.earlier.length ? h('div', { class: 'earlier' }, h('h2', {}, 'Still to do from earlier'), h('ul', {}, current.earlier.map((it, i) => h('li', {}, h('span', {}, it.do), h('button', { class: 'link', 'aria-label': `Done: ${it.do}`, onclick: () => { current.earlier.splice(i, 1); drawNow(); } }, 'Done'))))) : '');
    return;
  }
  const flying = MAIN.findIndex((s) => s.id === guide.step) > 0;
  const text = {
    red: ['Not ready', enough(p) ? `I already know ${name}. Press Start listening and you are ready.` : `Join the ${name} voice channel, then press Start listening.`],
    yellow: ['Working', isQuiet(p) ? `It is quiet on ${name}. I will go green when I hear someone. If people are talking, share the tab again with its sound on.`
      : `${flying ? 'If ATC is waiting for you, check in now.' : 'Stay muted.'} I am learning how ${name} talks.`],
    green: ['Ready to go', flying ? `Listening to ${name}. Your instructions will appear here.` : `You can contact ${name}. Your instructions will appear here.`],
  }[c];
  box.className = `now light ${c}`;
  box.replaceChildren(h('div', { class: 'lights', 'aria-hidden': 'true' }, ['red', 'yellow', 'green'].map((x) => h('i', { class: x === c ? `on ${x}` : '' }))),
    h('div', {}, h('h1', {}, text[0]), h('p', {}, text[1]), c === 'yellow' && !isQuiet(p) ? h('p', { class: 'count' }, countdown(p)) : ''));
}
const countdown = (p) => `Green in ${clock(Math.max(1, Math.ceil(MINUTE - p.secs)))}, or sooner if I hear enough.`;
function drawLog() {
  const rows = log.filter((r) => show === 'all' || r.who === 'you' || r.who === 'maybe').slice(-60).reverse();
  const tag = { you: 'For you', maybe: 'Maybe for you', other: 'To another plane', none: '' };
  $('log').replaceChildren(...(rows.length ? rows.map((r) => h('li', { class: r.who }, h('span', {}, r.time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }), (r.speaker === 'pilot' ? 'A pilot talking' : tag[r.who]) && h('b', {}, r.speaker === 'pilot' ? 'A pilot talking' : tag[r.who]), r.practice && h('i', {}, 'Practice')), h('p', {}, r.text)))
    : [h('li', { class: 'empty' }, show === 'mine' ? 'Nothing for you yet.' : 'Calls appear here as you hear them.')]));
  const rep = profile(hearing).replies || []; $('replies').hidden = !rep.length; $('replies').querySelector('ul').replaceChildren(...rep.map((t) => h('li', {}, t)));
}
const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 5).map((x) => x[0]).join(', ');
function drawLearn() {
  const focus = document.activeElement?.dataset?.ap;
  $('learn').replaceChildren(...stops().map(({ key, name, freq }) => {
    const p = profile(key), t = tuning(p), c = lightOf(key), here = key === hearing, staff = controllersAt(key), a = live.atis[key];
    const facts = [p.lines ? `${p.lines} ${p.lines === 1 ? 'call' : 'calls'} heard` : '', t.pace ? `about ${t.pace} words a minute` : '', top(p.rwys) && `runways ${top(p.rwys)}`, top(p.ways) && `taxiways ${top(p.ways)}`].filter(Boolean).join(', ');
    const info = [staff.length ? `On duty: ${staff.map((x) => `${x.holder} (${POSITIONS[x.position] || x.position})`).join(', ')}.` : '', a ? `Information ${a.letter}, departures ${a.dep || '?'}, arrivals ${a.arr || '?'}, ${a.qnh || ''}.` : ''].filter(Boolean).join(' ');
    return h('button', { class: 'ap', type: 'button', 'data-ap': key, 'aria-pressed': String(here), onclick: () => { if (key === hearing) return; tuneTo(key); listener.splitter.reset(); if (key.endsWith('CC')) guide.center = key; guide.step = arrivedAt(guide.step, { key, from: flight.from, to: flight.to }); keepGuide(); say(''); drawLive(); } },
      h('span', { class: `sign ${here ? 'loc' : 'twy'}` }, key), h('b', {}, `${name}${here ? ', you are here' : key === following.expect ? ', next' : ''}`), lamp(c),
      h('span', { class: `bar ${c}` }, h('i', { style: `width:${(enough(p) ? 1 : progress(p) * 0.97) * 100}%` })),
      freq && h('small', {}, `Frequency ${freq}`), facts && h('small', {}, facts), info && h('small', {}, info),
      p.changed && h('small', { class: 'bad' }, 'The controller changed, so learning started again.'));
  }));
  if (focus) document.querySelector(`[data-ap="${focus}"]`)?.focus();
}
/** The card about your plane and the ATIS. */
function drawMe() {
  const box = $('me'), p = mine(), w = where(p), busy = box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT'; if (busy) return;
  if (!hasLive) { box.replaceChildren(h('p', {}, h('b', {}, 'Want me to find your plane, your stand and the ATIS? '), 'Only the app can do that. ', h('a', { href: '#get', onclick: (e) => { e.preventDefault(); $('get').showModal(); } }, 'Get the app'))); return; }
  const dep = MAIN.findIndex((x) => x.id === guide.step) < 5 && guide.step !== 'around', k = dep ? flight.from : flight.to, a = live.atis[k];
  const atis = a ? h('div', { class: 'atis' }, h('span', { class: 'sign info' }, a.letter), h('p', {}, h('b', {}, `${place(k)} ATIS, information ${NATO[a.letter.charCodeAt(0) - 65] || a.letter}`), h('br'), `${dep ? `Take off from runway ${a.dep || '?'}` : `Land on runway ${a.arr || '?'}`}${a.wind ? `, ${a.wind}` : ''}${a.pressure ? `, ${a.pressure}` : ''}`)) : '';
  if (!live.at) { box.replaceChildren(h('p', {}, live.error ? `${live.error} Trying again.` : 'Looking for your plane.')); return; }
  if (p) {
    const wrong = w.at && !w.air && guide.step === 'clearance' && w.icao !== flight.from;
    box.replaceChildren(h('div', { class: 'me-top' }, h('div', {}, h('h2', {}, w.text), h('p', { class: 'small' }, `${p.callsign.replace('-', ' ')}, ${p.type}, flown by ${p.pilot}. ${w.air ? `${Math.max(0, Math.round(p.alt)).toLocaleString('en-US')} feet, ${Math.round(p.speed)} knots.` : w.stand && !w.sure ? 'Check the number painted at your stand.' : ''}`)),
      h('a', { class: 'btn quiet', href: `https://flighteye.org/flighteye/#${encodeURIComponent(p.callsign)}`, target: 'flighteye', rel: 'noopener' }, 'See it on FlightEye')), atis,
      wrong ? h('p', { class: 'warn' }, `Your plane is at ${place(w.icao)}, but your flight starts at ${place(flight.from)}. `, h('button', { class: 'link', onclick: () => { setFlight({ from: w.icao, to: flight.to === w.icao ? flight.from : flight.to, route: '' }); drawLive(); } }, `Start from ${place(w.icao)}`)) : '');
    return;
  }
  const near = maybeMe(live.planes, cs);
  box.replaceChildren(h('h2', {}, `${cs.spoken} is not in the game yet`), h('p', { class: 'small' }, live.error || (near.length ? 'Is one of these you?' : 'Join the game with this callsign, or tell me your Roblox username.')),
    near.length ? h('div', { class: 'controls' }, near.map((x) => h('button', { class: 'btn quiet', onclick: () => { setFlight({ call: x.callsign.replace('-', ' '), pilot: x.pilot, type: x.type }); drawLive(); } }, `${x.callsign.replace('-', ' ')}, ${x.type}`))) : '',
    h('form', { class: 'join', onsubmit: (e) => { e.preventDefault(); const v = e.target.elements[0].value.trim(); document.activeElement.blur(); setFlight({ pilot: v }); const me = findMe(live.planes, null, v); if (me) setFlight({ call: me.callsign.replace('-', ' '), type: me.type }); drawLive(); if (v && !me) say(`${v} is not flying right now. I will keep looking.`); } }, Object.assign(h('input', { 'aria-label': 'Roblox username', placeholder: 'Roblox username', autocomplete: 'off', spellcheck: 'false' }), { value: flight.pilot }), h('button', { class: 'btn quiet' }, 'Find me')), atis);
}
/** Called after every live update: follows your plane and watches the ATIS. */
let lastAtis = {};
function track() {
  const p = mine(), now = where(p), stepWas = guide.step;
  if (now && !beforePractice) {
    if (hereFor !== p.callsign) { here = null; hereFor = p.callsign; }
    if (p.type && !flight.type) setFlight({ type: p.type });
    guide.step = moveOn(guide.step, here, now, flight); here = now;
    if (guide.step !== stepWas) { keepGuide(); popStep(Date.now() - lastCall < 12000 ? 9000 : 0); }
  }
  for (const k of [flight.from, flight.to]) {
    const a = live.atis[k], was = lastAtis[k], dep = k === flight.from, early = MAIN.findIndex((x) => x.id === guide.step) < 5;
    if (a && was && was !== a.letter && dep === early && guide.step !== 'done') pop({ title: `New ATIS at ${place(k)}: information ${NATO[a.letter.charCodeAt(0) - 65] || a.letter}`, todo: `${dep ? `Take off from runway ${a.dep || '?'}` : `Land on runway ${a.arr || '?'}`}${a.wind ? `, ${a.wind}` : ''}.` }, 1);
    if (a) lastAtis[k] = a.letter;
  }
}
/** A flight plan was filed in Discord. If it is yours, use it. */
function filed(d) {
  const p = readPlan(d); if (!p || !user || !isMyPlan(d, cs, flight.pilot) || MAIN.findIndex((x) => x.id === guide.step) > 1) return;
  const same = ['from', 'to', 'level', 'rules', 'type', 'route'].every((k) => p[k] === flight[k]); if (same) return;
  // Some pilots file a radio callsign that differs from the one in the game. The Roblox name still finds the plane.
  setFlight({ ...p, pilot: flight.pilot || String(d.robloxName || '').slice(0, 40) });
  if (view === 'live') drawLive(); if (view === 'plan') openPlan();
  say(`I loaded the flight plan you filed: ${place(p.from)} to ${place(p.to)}${p.level ? `, flight level ${p.level}` : ''}.`);
  pop({ title: 'Your flight plan is loaded', todo: `${place(p.from)} to ${place(p.to)}${p.level ? `, flight level ${p.level}` : ''}.` }); popStep(6000);
}
app?.onPlan(filed);
function drawPops() { const on = popsOn(); $('pops').setAttribute('aria-pressed', String(on)); $('pops').textContent = on ? 'Pop-ups are on' : 'Turn on pop-ups'; }
$('pops').addEventListener('click', async () => {
  const on = !popsOn(), bad = await setPops(on); drawPops(); say(bad, !!bad);
  if (on && !bad) popStep();
});
function drawTop() {
  const [a, how] = whereAmI();
  $('l-call').textContent = cs.spoken; $('l-code').textContent = cs.known ? (cs.game !== cs.radio ? `${cs.written}, also ${cs.name === cs.game ? cs.radio : cs.game} ${cs.number}` : cs.written) : '';
  $('l-at').textContent = a; $('l-at-how').textContent = how; $('l-to').textContent = place(flight.to); $('l-to-code').textContent = flight.to;
}
function drawLive() {
  if (!cs) return;
  drawTop();
  $('listen').textContent = starting ? 'Getting ready' : listening ? 'Stop listening' : 'Start listening'; $('listen').disabled = starting;
  $('listen').classList.toggle('stop', listening); $('meter').hidden = !listening;
  drawMe(); drawNow(); drawLog(); drawLearn();
}

$('listen').addEventListener('click', () => { if (listening) { stopListening(); say(''); drawLive(); } else $('before').showModal(); });
$('nogo').addEventListener('click', () => $('before').close());
$('go').addEventListener('click', async () => {
  $('before').close(); starting = true; drawLive();
  try {
    await listener.startTab();            // must come first, while the click still counts
    say('Getting the speech model ready.');
    await listener.loadModel($('model').value);
    if (!listener.stream) throw new Error('Sharing stopped. Press Start listening to try again.');
    if (beforePractice) { guide = beforePractice; beforePractice = null; current = null; }
    tune(); listening = true; started = lastSound = Date.now(); say('');
  } catch (e) { listener.stop(); say(e.message, true); }
  starting = false; drawLive();
});
function stopListening() { if (listening) listener.stop(); listening = false; save('rb.profiles', profiles); }

let lastTick = Date.now();
setInterval(() => {
  const now = Date.now(), gone = Math.min(5, (now - lastTick) / 1000); lastTick = now;
  if (!listening) return;
  const p = profile(hearing), was = enough(p), quiet = isQuiet(p);
  p.secs += gone; p.at = now;
  if (Math.floor(now / 5000) !== Math.floor((now - gone * 1000) / 5000)) save('rb.profiles', profiles);
  if (now - Math.max(lastSound, started) > 60000) say(`No sound for a minute. If people are talking, ${app ? 'check that Discord is not muted, and that Readback is allowed to hear this computer in your privacy settings.' : 'stop and share again with “Also share tab audio” turned on.'}`, true);
  else if ($('l-msg').textContent.startsWith('No sound')) say('');
  if (view === 'live') {
    if (was !== enough(p) || quiet !== isQuiet(p)) drawNow(); else { const c = document.querySelector('.count'); if (c) c.textContent = countdown(p); }
    drawLearn();
  }
  if (view === 'plan') drawStops();
}, 1000);

for (const b of document.querySelectorAll('[data-show]')) b.addEventListener('click', () => { show = b.dataset.show; document.querySelectorAll('[data-show]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); drawLog(); });
$('type-form').addEventListener('submit', (e) => { e.preventDefault(); const t = $('typed').value.trim(); if (!t) return; const named = understand(t, cs).who !== 'none'; handle(named ? t : `${cs.spoken}, ${t}`); $('typed').value = ''; });
$('model').value = load('rb.model', 'base');
$('model').addEventListener('change', () => { save('rb.model', $('model').value); if (listening) say('The new speech model is used the next time you start listening.'); });
$('file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { say('Getting the speech model ready.'); await listener.loadModel($('model').value); say('Reading the recording.'); await listener.readFile(f); say(''); }
  catch (err) { say(/decode/i.test(err.message) ? 'That file could not be opened. Try a WAV or MP3.' : err.message, true); }
  e.target.value = '';
});

let drill = 0;
$('practice').addEventListener('click', () => {
  const a = AIRPORTS[flight.from], r = (live.atis[flight.from]?.dep || a.runways.at(-1)).split(' ')[0], spoken = r.replace('L', ' left').replace('R', ' right').replace('C', ' center');
  const arr = spokenRwy((live.atis[flight.to]?.arr || AIRPORTS[flight.to].runways.at(-1)).split(' ')[0]);
  const lines = [`${cs.spoken}, cleared to ${place(flight.to)} as filed, climb and maintain 3,000 feet, squawk 4231.`, `${cs.spoken}, push and start approved, facing west.`,
    `Speedbird 4412, hold position.`, `Holding position, Speedbird 4412.`, `${cs.spoken}, taxi to holding point runway ${spoken} via Alpha, Bravo, hold short runway ${spoken}.`, `${cs.spoken}, after the Airbus A320 passes from left to right, continue taxi on Bravo.`, `${cs.spoken}, contact ${a.name} Tower${a.freq.TWR ? ` on ${a.freq.TWR}` : ''}.`,
    `${cs.spoken}, runway ${spoken}, line up and wait.`, `${cs.spoken}, wind 270 at 8, runway ${spoken}, cleared for takeoff.`, `${cs.spoken}, contact ${centerOf(flight.from)?.name || a.name} Center on ${centerOf(flight.from)?.freq || '124.850'}.`, `${cs.spoken}, radar contact, turn right heading 030, climb flight level 40.`,
    ...stops().filter((s) => s.freq).slice(1, -1).flatMap((s) => [`${cs.spoken}, contact ${s.name} on ${s.freq}.`, `${cs.spoken}, ${s.name}, radar contact, maintain flight level 40.`]),
    `${cs.spoken}, contact ${centerOf(flight.to)?.name || place(flight.to)} Center on ${centerOf(flight.to)?.freq || '135.250'}.`, `${cs.spoken}, expect ILS runway ${arr}, turn left heading 360, descend to 2,000 feet.`, `${cs.spoken}, turn left heading 290, cleared ILS approach runway ${arr}, report once established.`,
    `${cs.spoken}, contact ${place(flight.to)} Tower.`, `${cs.spoken}, wind 230 at 9, runway ${arr}, cleared to land.`, `${cs.spoken}, contact ${place(flight.to)} Ground.`, `${cs.spoken}, taxi Alpha, stand 8.`];
  if (drill % lines.length === 0) { beforePractice ||= { ...guide }; guide = freshGuide(); current = null; }
  handle(lines[drill++ % lines.length], { practice: true });
  say('Practice call. Press again for the next one.');
});

/* ---------- flight plan ---------- */
$('types').append(...AIRCRAFT.map((a) => h('option', { value: a })));
const planMap = new FlightMap($('plan-map'), { chart: true });
const fields = { call: 'p-call', type: 'p-type', from: 'p-from', to: 'p-to', rules: 'p-rules', level: 'p-level', route: 'p-route' };
function openPlan() { for (const [k, id] of Object.entries(fields)) $(id).value = k === 'call' ? parseCallsign(flight.call)?.written || flight.call : flight[k]; drawPlan(true); }
const plan = () => Object.fromEntries(Object.entries(fields).map(([k, id]) => [k, $(id).value.trim()]));
function drawPlan(refit) {
  const p = plan(), c = parseCallsign(p.call), words = p.route.toUpperCase().split(/[\s,>-]+/).filter(Boolean), known = (w) => !!spot(w) && !AIRPORTS[w];
  const bad = words.filter((w) => !known(w) && w !== 'DCT' && !AIRPORTS[w]);
  $('p-feet').textContent = /^\d+$/.test(p.level) ? `${(Number(p.level) * 100).toLocaleString('en-US')} feet` : 'In hundreds of feet';
  $('p-route-msg').textContent = bad.length ? `Not on the map: ${bad.join(', ')}. Check the spelling.` : '';
  const missing = [!c && 'a callsign', !p.type && 'an aircraft', !/^\d{2,3}$/.test(p.level) && 'a flight level'].filter(Boolean);
  $('p-msg').textContent = p.from === p.to ? 'Pick two different airports.' : '';
  const ready = !missing.length && p.from !== p.to;
  $('p-out').textContent = ready ? `/createflightplan callsign:${c.written} aircraft:${p.type} flightrules:${p.rules} departing:${place(p.from)} arriving:${place(p.to)} flightlevel:${p.level.padStart(3, '0')} route:${words.join(' ') || 'DCT'}` : `Add ${new Intl.ListFormat('en').format(missing.length ? missing : ['two different airports'])} to finish.`;
  $('copy').disabled = !ready; $('use').disabled = !c || p.from === p.to; $('copy-msg').textContent = '';
  planMap.route = [p.from, ...words.filter(known), p.to]; if (refit) planMap.fitRoute(); planMap.draw(); drawStops();
}
function drawStops() {
  const p = plan(); if (p.from === p.to) { $('p-stops').replaceChildren(); return; }
  $('p-stops').replaceChildren(...stopsOn(p, p.from === flight.from && p.to === flight.to ? extra : []).map((s) => h('li', {}, h('b', {}, s.name), h('span', {}, s.freq || 'Ground and Tower'), lamp(lightOf(s.key)))));
}
for (const [id, f] of [['pz-in', () => planMap.zoom(1.5)], ['pz-out', () => planMap.zoom(1 / 1.5)], ['pz-all', () => planMap.fitAll()], ['pz-route', () => planMap.fitRoute()]]) $(id).addEventListener('click', f);
$('plan-form').addEventListener('input', (e) => drawPlan(['p-from', 'p-to', 'p-route'].includes(e.target.id)));
$('plan-form').addEventListener('submit', (e) => e.preventDefault());
$('suggest').addEventListener('click', () => { const p = plan(); $('p-route').value = suggestRoute(p.from, p.to).join(' ') || 'DCT'; drawPlan(true); });
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('p-out').textContent); $('copy-msg').textContent = 'Copied. Paste it into Discord.'; } catch { getSelection().selectAllChildren($('p-out')); $('copy-msg').textContent = 'Press Ctrl+C or ⌘C to copy.'; }
});
$('use').addEventListener('click', () => { const p = plan(); p.call = parseCallsign(p.call).spoken; setFlight(p); openPlan(); $('copy-msg').textContent = 'Saved. Live ATC now uses this flight.'; });

/* ---------- FlightEye ---------- */
// flighteye.org does not allow other sites to show it inside a page, so the real site opens beside this one.
$('flighteye').addEventListener('click', (e) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || innerWidth < 900) return; // a normal new tab
  const w = Math.round(screen.availWidth / 2), win = window.open(e.currentTarget.href, 'flighteye', `popup,width=${w},height=${screen.availHeight},left=${(screen.availLeft || 0) + screen.availWidth - w},top=${screen.availTop || 0}`);
  if (win) e.preventDefault(); // if the window was blocked, the link still opens a tab
});

/* ---------- live map ---------- */
const eyeMap = new FlightMap($('eye-map'), { onPick: (c) => { picked = c; drawEye(); } });
function openEye() { drawEye(); poll(); }
function drawEye() {
  const me = mine();
  $('eye-off').hidden = hasLive && !(live.error && !live.at);
  if (!hasLive) { $('eye-off').replaceChildren(h('h2', {}, 'Live flights are not connected'), h('p', {}, 'Live flights work in the Readback app. Press Get the app at the top.')); $('eye-sum').textContent = ''; return; }
  if (live.error && !live.at) $('eye-off').replaceChildren(h('h2', {}, 'Live flights are not loading'), h('p', {}, `${live.error} Trying again every few seconds.`));
  const staffed = new Set(live.controllers.filter((c) => c.holder).map((c) => c.airport));
  Object.assign(eyeMap, { planes: live.planes, mine: me?.callsign, picked, route: [flight.from, ...flight.route.split(' ').filter((w) => FIXES.some((f) => f[0] === w)), flight.to], staffed });
  eyeMap.draw();
  const n = live.planes.length;
  $('eye-sum').textContent = !live.at ? 'Loading flights.' : live.error ? `${live.error} Showing flights from ${new Date(live.at).toLocaleTimeString()}.` : `${n} ${n === 1 ? 'flight' : 'flights'} now. ATC at ${staffed.size} ${staffed.size === 1 ? 'airport' : 'airports'}, shown in green. ${me ? 'You are the yellow plane.' : `${cs.spoken} is not in the game yet.`}`;
  const p = live.planes.find((x) => x.callsign === picked) || (picked ? null : me);
  $('eye-pick').replaceChildren(...(p ? [h('h2', {}, p.callsign), h('p', { class: 'small' }, `${p.type}, flown by ${p.pilot}`), h('dl', {}, ...[['Height', `${Math.max(0, Math.round(p.alt)).toLocaleString('en-US')} feet`], ['Speed', `${Math.round(p.speed)} knots`], ['Heading', `${String(p.heading).padStart(3, '0')}°`], [p.ground ? 'On the ground near' : 'Nearest airport', place(nearest(p).icao)]].flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)])), p.emergency && h('p', { class: 'bad' }, 'Emergency')].filter(Boolean) : []));
  const q = $('eye-find').value.toLowerCase(), scroll = $('eye-list').scrollTop;
  const rows = live.planes.filter((x) => `${x.callsign} ${x.pilot} ${x.type}`.toLowerCase().includes(q)).sort((a, b) => a.callsign.localeCompare(b.callsign));
  $('eye-list').replaceChildren(...rows.map((x) => h('li', {}, h('button', { 'aria-pressed': String(x.callsign === picked), onclick: () => { picked = x.callsign; eyeMap.fit([[x.x - 6000, x.y - 6000], [x.x + 6000, x.y + 6000]]); drawEye(); } }, h('b', {}, x.callsign), h('span', {}, x.ground ? 'Ground' : `${Math.round(x.alt).toLocaleString('en-US')} ft`), h('small', {}, x.type)))), ...(!rows.length && live.at ? [h('li', { class: 'small' }, q ? 'No flight matches that.' : 'Nobody is flying right now.')] : []));
  $('eye-list').scrollTop = scroll;
}
$('eye-find').addEventListener('input', drawEye);
$('z-in').addEventListener('click', () => eyeMap.zoom(1.5)); $('z-out').addEventListener('click', () => eyeMap.zoom(1 / 1.5)); $('z-all').addEventListener('click', () => eyeMap.fitAll());
$('z-me').addEventListener('click', () => { const p = mine(); if (p) { picked = p.callsign; eyeMap.fit([[p.x - 6000, p.y - 6000], [p.x + 6000, p.y + 6000]]); drawEye(); } else eyeMap.fitRoute(); });

let atcAt = 0, polling = false, timer = 0;
async function poll() {
  clearTimeout(timer);
  if (hasLive && user && cs && !polling && (!document.hidden || app || popsOn()) && ['live', 'eye', 'plan'].includes(view)) {
    polling = true;
    const wantAtc = Date.now() - atcAt > 20000; if (wantAtc) atcAt = Date.now();
    await Promise.all([refreshPlanes(), wantAtc && refreshAtc()]); polling = false;
    // A new person took over an airport we had learned: start that airport again.
    for (const { key: icao } of stops()) {
      const now = controllersAt(icao).map((c) => c.holder).sort().join(','), p = profile(icao);
      if (now && p.controller && p.controller !== now && !now.split(',').some((n) => p.controller.split(',').includes(n))) { profiles[icao] = { ...newProfile(), controller: now, changed: true }; save('rb.profiles', profiles); drawNow(); }
      else if (now) p.controller = now;
    }
    track();
    if (view === 'live') { drawTop(); drawMe(); drawLearn(); if (!document.activeElement?.id?.startsWith('fill-')) drawNext(); } if (view === 'eye') drawEye();
  }
  timer = setTimeout(poll, 5000);
}
document.addEventListener('visibilitychange', () => !document.hidden && poll());

/* ---------- start ---------- */
drawPops(); $('in-app').hidden = !app; $('in-web').hidden = !!app; for (const e of document.querySelectorAll('.get')) { e.hidden = !!app; e.addEventListener('click', (x) => { x.preventDefault(); $('get').showModal(); }); } $('noget').addEventListener('click', () => $('get').close()); $('go').textContent = app ? 'Start' : 'Choose tab';
$('preview').hidden = !IS_LOCAL; $('tab-map').hidden = !hasLive;
document.fonts?.ready.then(() => { eyeMap.draw(); planMap.draw(); });
finishSignIn().then((u) => (u ? enter(u) : go('signin'))).catch((e) => { go('signin'); $('signin-msg').textContent = e.message; }).finally(poll);
