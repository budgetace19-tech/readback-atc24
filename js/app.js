import { CONFIG, IS_LOCAL } from '../config.js';
import { AIRPORTS, AIRCRAFT, POSITIONS } from './data.js';
import { FIXES } from './fixes.js';
import { parseCallsign, understand, learn, carryOver, newProfile, tuning } from './atc.js';
import { finishSignIn, signIn, signOut, returnUrl } from './discord.js';
import { Listener } from './listener.js';
import { hasLive, live, refreshPlanes, refreshAtc, findPlane, controllersAt, nearest } from './live.js';
import { FlightMap, suggestRoute } from './map.js';

const LEARN = 600, KEEP_HOURS = 6;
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
let flight = { call: '', from: 'IRFD', to: 'IPPH', type: '', rules: 'IFR', level: '', route: '', ...load('rb.flight', {}) };
let hearing = flight.from; // which airport's voice channel we are in
const log = [];
let profiles = load('rb.profiles', {});
for (const [k, p] of Object.entries(profiles)) if (Date.now() - p.at > KEEP_HOURS * 36e5) delete profiles[k];
const profile = (icao) => (profiles[icao] ??= newProfile());
const learned = (icao) => profile(icao).secs >= LEARN;

/* ---------- screens ---------- */
function go(v) {
  view = v;
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== `v-${v}`;
  const inside = ['live', 'plan', 'eye'].includes(v);
  $('tabs').hidden = !inside; $('account').hidden = !user;
  for (const b of $('tabs').children) { if (b.dataset.view === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  if (user) $('who').replaceChildren(...[user.picture && h('img', { src: user.picture, alt: '' }), h('span', {}, user.name)].filter(Boolean));
  if (v === 'start') { $('s-call').value = flight.call; $('s-from').value = flight.from; $('s-to').value = flight.to; hearCall(); }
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
  $('s-hear').textContent = c ? (c.known ? `ATC will say “${c.spoken}”. Written as ${c.written}.` : `ATC will say “${c.spoken}”.`) : 'Type it either way: EZY1581 or HARD1581.';
  return c;
}
$('s-call').addEventListener('input', () => { hearCall(); $('s-msg').textContent = ''; });
$('start-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const c = hearCall();
  if (!c) { $('s-msg').textContent = 'Enter an airline and a number, like EZY1581.'; $('s-call').focus(); return; }
  if ($('s-from').value === $('s-to').value) { $('s-msg').textContent = 'Pick two different airports.'; return; }
  setFlight({ call: c.written, from: $('s-from').value, to: $('s-to').value }); go('live');
});
$('edit-flight').addEventListener('click', () => go('start'));
function setFlight(f) {
  if ((f.from && f.from !== flight.from) || (f.to && f.to !== flight.to)) { if (f.route === undefined) f.route = ''; hearing = f.from || flight.from; }
  if (f.call && f.call !== flight.call) current = null;
  flight = { ...flight, ...f }; cs = parseCallsign(flight.call); save('rb.flight', flight);
}
function whereAmI() {
  const p = findPlane(cs);
  if (p) { const n = nearest(p); return n.distance < 4500 && p.ground ? [place(n.icao), `${n.icao}, from live data`] : [p.ground ? 'On the ground' : 'In the air', `Nearest airport: ${place(n.icao)}`]; }
  return [place(hearing), `${hearing}, the channel you picked`];
}

/* ---------- live ATC ---------- */
const listener = new Listener({
  text: (text, info) => handle(text, info),
  level: (v) => { $('meter').firstElementChild.style.width = `${Math.min(100, v * 500)}%`; if (v > 0.006) lastSound = Date.now(); },
  progress: (a, b) => say(`Downloading the speech model: ${Math.round(a / 1e6)} of ${Math.round(b / 1e6)} MB`),
  ready: () => say(''), busy: () => {},
  ended: () => { listening = false; say('Sharing stopped. Press Start listening to carry on.', true); drawLive(); },
  error: (m) => say(m, true),
});
function say(t, bad) { $('l-msg').textContent = t; $('l-msg').classList.toggle('bad', !!bad); }
const tune = () => { const t = tuning(profile(hearing)); listener.splitter.silence = t.silence; listener.splitter.minLevel = t.floor; };

/** Takes one heard line, learns from it, and updates the screen. */
function handle(text, info = {}) {
  const at = hearing, r = understand(text, cs, { airport: at });
  // ATC often pauses after your callsign. Treat the next few seconds as still for you.
  if (r.who === 'none' && r.items.length && Date.now() - lastMine < 8000) { r.who = 'you'; r.followOn = true; }
  if (info.seconds && !info.file) { learn(profile(at), r.canon, info); save('rb.profiles', profiles); tune(); }
  lastMine = r.who === 'you' && !r.items.length ? Date.now() : 0;
  if (r.station && r.station.icao !== at && [flight.from, flight.to].includes(r.station.icao)) say(`I heard ${place(r.station.icao)} ${POSITIONS[r.station.position]}. If you changed channel, pick ${place(r.station.icao)} below.`);
  log.push({ ...r, time: new Date(), practice: info.practice }); if (log.length > 200) log.shift();
  if ((r.who === 'you' || r.who === 'maybe') && r.items.length) {
    const left = current ? carryOver([...current.earlier, ...current.items.filter((_, i) => !current.done.has(i))], r.items) : [];
    current = { earlier: r.who === 'you' ? left : current ? [...current.earlier, ...current.items.filter((_, i) => !current.done.has(i) )].filter((i) => i.kind !== 'info').slice(-4) : [], ...r, done: new Set(), practice: info.practice };
  }
  drawNow(); drawLog(); drawLearn();
}

function drawNow() {
  const box = $('now'), p = profile(hearing), ok = learned(hearing);
  if (current) {
    box.className = 'now';
    const signs = { runway: 'rwy', taxiway: 'twy' };
    box.replaceChildren(
      h('div', { class: 'now-head' }, h('h2', {}, 'Do this now'), h('button', { class: 'link', onclick: () => { current = null; drawNow(); } }, 'Clear')),
      current.who === 'maybe' ? h('p', { class: 'warn' }, `This may not be for you. I heard “${current.heard}”. Ask ATC to say again.`) : '',
      !ok && !current.practice ? h('p', { class: 'warn' }, `Still learning ${place(hearing)}, so this is more likely to be wrong.`) : '',
      h('ol', { class: 'steps' }, current.items.map((it, i) => h('li', { class: `step${it.urgent ? ' urgent' : ''}${current.done.has(i) ? ' done' : ''}` },
        it.sign ? h('span', { class: `sign lead ${signs[it.signType] || 'info'}${it.sign.length > 4 ? ' long' : ''}` }, it.sign) : h('span', { class: 'sign none' }),
        h('div', {}, h('p', { class: 'do' }, it.do), it.ways?.length ? h('div', { class: 'ways', 'aria-hidden': 'true' }, it.ways.map((w) => h('span', { class: 'sign twy' }, w))) : '', it.note ? h('p', { class: 'note' }, it.note) : ''),
        h('button', { class: 'tick', 'aria-label': `Done: ${it.do}`, 'aria-pressed': String(current.done.has(i)), onclick: () => { current.done.has(i) ? current.done.delete(i) : current.done.add(i); drawNow(); } }, '✓')))),
      current.readback ? h('div', { class: 'say' }, h('span', {}, 'Say back to ATC'), h('p', {}, current.readback)) : '',
      current.earlier.length ? h('div', { class: 'earlier' }, h('h2', {}, 'Still to do from earlier'), h('ul', {}, current.earlier.map((it, i) => h('li', {}, h('span', {}, it.do), h('button', { class: 'link', 'aria-label': `Done: ${it.do}`, onclick: () => { current.earlier.splice(i, 1); drawNow(); } }, 'Done'))))) : '');
    return;
  }
  if (ok) {
    box.className = 'now go';
    box.replaceChildren(h('h1', {}, `Ready to contact ${place(hearing)}`), h('p', {}, listening ? 'Your instructions will appear here when ATC calls you.' : 'Start listening so your instructions can appear here.'));
  } else {
    box.className = 'now wait';
    box.replaceChildren(h('div', { class: 'clock' }, clock(Math.max(0, LEARN - p.secs))), h('h1', {}, 'Do not contact ATC yet'),
      h('p', {}, listening ? `Stay muted in the ${place(hearing)} channel while I learn how this controller talks.` : `Join the ${place(hearing)} voice channel, then press Start listening.`));
  }
}
function drawLog() {
  const rows = log.filter((r) => show === 'all' || r.who === 'you' || r.who === 'maybe').slice(-60).reverse();
  const tag = { you: 'For you', maybe: 'Maybe for you', other: 'Another plane', none: '' };
  $('log').replaceChildren(...(rows.length ? rows.map((r) => h('li', { class: r.who }, h('span', {}, r.time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }), tag[r.who] && h('b', {}, tag[r.who]), r.practice && h('i', {}, 'Practice')), h('p', {}, r.text)))
    : [h('li', { class: 'empty' }, show === 'mine' ? 'Nothing for you yet.' : 'Calls appear here as you hear them.')]));
}
const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 5).map((x) => x[0]).join(', ');
function drawLearn() {
  const focus = document.activeElement?.dataset?.ap;
  $('learn').replaceChildren(...[flight.from, flight.to].map((icao) => {
    const p = profile(icao), t = tuning(p), full = p.secs >= LEARN, staff = controllersAt(icao), a = live.atis[icao];
    const facts = [p.lines ? `${p.lines} calls heard` : '', t.pace ? `about ${t.pace} words a minute` : '', top(p.rwys) && `runways ${top(p.rwys)}`, top(p.ways) && `taxiways ${top(p.ways)}`].filter(Boolean).join(', ');
    const info = [staff.length ? `On duty: ${staff.map((c) => `${c.holder} (${POSITIONS[c.position] || c.position})`).join(', ')}.` : '', a ? `Information ${a.letter}, departures ${a.dep || '?'}, arrivals ${a.arr || '?'}, ${a.qnh || ''}.` : ''].filter(Boolean).join(' ');
    return h('button', { class: 'ap', type: 'button', 'data-ap': icao, 'aria-pressed': String(hearing === icao), onclick: () => { hearing = icao; listener.splitter.reset(); tune(); say(''); drawLive(); } },
      h('span', { class: `sign ${hearing === icao ? 'loc' : 'twy'}` }, icao), h('b', {}, `${place(icao)}${hearing === icao ? (listening ? ', listening now' : ', selected') : ''}`), h('span', { class: 'time' }, full ? 'Learned' : `${clock(p.secs)} of 10:00`),
      h('span', { class: `bar${full ? ' full' : ''}` }, h('i', { style: `width:${Math.min(100, (p.secs / LEARN) * 100)}%` })),
      facts && h('small', {}, facts), info && h('small', {}, info),
      p.changed && h('small', { class: 'bad' }, 'The controller changed, so learning started again.'));
  }));
  if (focus) document.querySelector(`[data-ap="${focus}"]`)?.focus();
}
function drawTop() {
  const [a, how] = whereAmI();
  $('l-call').textContent = cs.spoken; $('l-code').textContent = cs.known ? cs.written : '';
  $('l-at').textContent = a; $('l-at-how').textContent = how; $('l-to').textContent = place(flight.to); $('l-to-code').textContent = flight.to;
}
function drawLive() {
  if (!cs) return;
  drawTop();
  $('listen').textContent = starting ? 'Getting ready' : listening ? 'Stop listening' : 'Start listening'; $('listen').disabled = starting;
  $('listen').classList.toggle('stop', listening); $('meter').hidden = !listening;
  drawNow(); drawLog(); drawLearn();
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
    tune(); listening = true; started = lastSound = Date.now(); say('');
  } catch (e) { listener.stop(); say(e.message, true); }
  starting = false; drawLive();
});
function stopListening() { if (listening) listener.stop(); listening = false; save('rb.profiles', profiles); }

let lastTick = Date.now();
setInterval(() => {
  const now = Date.now(), gone = Math.min(5, (now - lastTick) / 1000); lastTick = now;
  if (!listening) return;
  const p = profile(hearing), was = p.secs >= LEARN;
  p.secs += gone; p.at = now;
  if (Math.floor(now / 5000) !== Math.floor((now - gone * 1000) / 5000)) save('rb.profiles', profiles);
  if (now - Math.max(lastSound, started) > 60000) say('No sound for a minute. If people are talking, stop and share again with “Also share tab audio” turned on.', true);
  else if ($('l-msg').textContent.startsWith('No sound')) say('');
  if (view === 'live') { if (!current || !was) { const c = document.querySelector('.clock'); if (c && p.secs < LEARN) c.textContent = clock(LEARN - p.secs); else if (!was && p.secs >= LEARN) drawNow(); } drawLearn(); }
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
  const lines = [`${cs.spoken}, cleared to ${place(flight.to)} as filed, climb and maintain 3,000 feet, squawk 4231.`, `${cs.spoken}, push and start approved, facing west.`,
    `Speedbird 4412, hold position.`, `${cs.spoken}, taxi to holding point runway ${spoken} via Alpha, Bravo, hold short runway ${spoken}.`, `${cs.spoken}, contact ${a.name} Tower${a.freq.TWR ? ` on ${a.freq.TWR}` : ''}.`,
    `${cs.spoken}, runway ${spoken}, line up and wait.`, `${cs.spoken}, wind 270 at 8, runway ${spoken}, cleared for takeoff.`];
  handle(lines[drill++ % lines.length], { practice: true });
  say('Practice call. Press again for the next one.');
});

/* ---------- flight plan ---------- */
$('types').append(...AIRCRAFT.map((a) => h('option', { value: a })));
const planMap = new FlightMap($('plan-map'));
const fields = { call: 'p-call', type: 'p-type', from: 'p-from', to: 'p-to', rules: 'p-rules', level: 'p-level', route: 'p-route' };
function openPlan() { for (const [k, id] of Object.entries(fields)) $(id).value = flight[k]; drawPlan(true); }
const plan = () => Object.fromEntries(Object.entries(fields).map(([k, id]) => [k, $(id).value.trim()]));
function drawPlan(refit) {
  const p = plan(), c = parseCallsign(p.call), words = p.route.toUpperCase().split(/[\s,>-]+/).filter(Boolean), names = new Set(FIXES.map((f) => f[0]));
  const bad = words.filter((w) => !names.has(w) && w !== 'DCT' && !AIRPORTS[w]);
  $('p-feet').textContent = /^\d+$/.test(p.level) ? `${(Number(p.level) * 100).toLocaleString('en-US')} feet` : 'In hundreds of feet';
  $('p-route-msg').textContent = bad.length ? `Not on the map: ${bad.join(', ')}. Check the spelling.` : '';
  const missing = [!c && 'a callsign', !p.type && 'an aircraft', !/^\d{2,3}$/.test(p.level) && 'a flight level'].filter(Boolean);
  $('p-msg').textContent = p.from === p.to ? 'Pick two different airports.' : '';
  const ready = !missing.length && p.from !== p.to;
  $('p-out').textContent = ready ? `/createflightplan callsign:${c.written} aircraft:${p.type} flightrules:${p.rules} departing:${place(p.from)} arriving:${place(p.to)} flightlevel:${p.level.padStart(3, '0')} route:${words.join(' ') || 'DCT'}` : `Add ${new Intl.ListFormat('en').format(missing.length ? missing : ['two different airports'])} to finish.`;
  $('copy').disabled = !ready; $('use').disabled = !c || p.from === p.to; $('copy-msg').textContent = '';
  planMap.route = [p.from, ...words.filter((w) => names.has(w)), p.to]; if (refit) planMap.fitRoute(); planMap.draw();
}
$('plan-form').addEventListener('input', (e) => drawPlan(['p-from', 'p-to', 'p-route'].includes(e.target.id)));
$('plan-form').addEventListener('submit', (e) => e.preventDefault());
$('suggest').addEventListener('click', () => { const p = plan(); $('p-route').value = suggestRoute(p.from, p.to).join(' ') || 'DCT'; drawPlan(true); });
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('p-out').textContent); $('copy-msg').textContent = 'Copied. Paste it into Discord.'; } catch { getSelection().selectAllChildren($('p-out')); $('copy-msg').textContent = 'Press Ctrl+C or ⌘C to copy.'; }
});
$('use').addEventListener('click', () => { const p = plan(); p.call = parseCallsign(p.call).written; setFlight(p); $('copy-msg').textContent = 'Saved. Live ATC now uses this flight.'; });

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
  const mine = findPlane(cs);
  $('eye-off').hidden = hasLive && !(live.error && !live.at);
  if (!hasLive) { $('eye-off').replaceChildren(h('h2', {}, 'Live flights are not connected'), h('p', {}, 'The site owner needs to add the relay address to config.js. The README explains how.')); $('eye-sum').textContent = ''; return; }
  if (live.error && !live.at) $('eye-off').replaceChildren(h('h2', {}, 'Live flights are not loading'), h('p', {}, `${live.error} Trying again every few seconds.`));
  const staffed = new Set(live.controllers.filter((c) => c.holder).map((c) => c.airport));
  Object.assign(eyeMap, { planes: live.planes, mine: mine?.callsign, picked, route: [flight.from, ...flight.route.split(' ').filter((w) => FIXES.some((f) => f[0] === w)), flight.to], staffed });
  eyeMap.draw();
  const n = live.planes.length;
  $('eye-sum').textContent = !live.at ? 'Loading flights.' : live.error ? `${live.error} Showing flights from ${new Date(live.at).toLocaleTimeString()}.` : `${n} ${n === 1 ? 'flight' : 'flights'} now. ATC at ${staffed.size} ${staffed.size === 1 ? 'airport' : 'airports'}, shown in green. ${mine ? 'You are the yellow plane.' : `${cs.spoken} is not in the game yet.`}`;
  const p = live.planes.find((x) => x.callsign === picked) || (picked ? null : mine);
  $('eye-pick').replaceChildren(...(p ? [h('h2', {}, p.callsign), h('p', { class: 'small' }, `${p.type}, flown by ${p.pilot}`), h('dl', {}, ...[['Height', `${Math.max(0, Math.round(p.alt)).toLocaleString('en-US')} feet`], ['Speed', `${Math.round(p.speed)} knots`], ['Heading', `${String(p.heading).padStart(3, '0')}°`], [p.ground ? 'On the ground near' : 'Nearest airport', place(nearest(p).icao)]].flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)])), p.emergency && h('p', { class: 'bad' }, 'Emergency')].filter(Boolean) : []));
  const q = $('eye-find').value.toLowerCase(), scroll = $('eye-list').scrollTop;
  const rows = live.planes.filter((x) => `${x.callsign} ${x.pilot} ${x.type}`.toLowerCase().includes(q)).sort((a, b) => a.callsign.localeCompare(b.callsign));
  $('eye-list').replaceChildren(...rows.map((x) => h('li', {}, h('button', { 'aria-pressed': String(x.callsign === picked), onclick: () => { picked = x.callsign; eyeMap.fit([[x.x - 6000, x.y - 6000], [x.x + 6000, x.y + 6000]]); drawEye(); } }, h('b', {}, x.callsign), h('span', {}, x.ground ? 'Ground' : `${Math.round(x.alt).toLocaleString('en-US')} ft`), h('small', {}, x.type)))), ...(!rows.length && live.at ? [h('li', { class: 'small' }, q ? 'No flight matches that.' : 'Nobody is flying right now.')] : []));
  $('eye-list').scrollTop = scroll;
}
$('eye-find').addEventListener('input', drawEye);
$('z-in').addEventListener('click', () => eyeMap.zoom(1.5)); $('z-out').addEventListener('click', () => eyeMap.zoom(1 / 1.5)); $('z-all').addEventListener('click', () => eyeMap.fitAll());
$('z-me').addEventListener('click', () => { const p = findPlane(cs); if (p) { picked = p.callsign; eyeMap.fit([[p.x - 6000, p.y - 6000], [p.x + 6000, p.y + 6000]]); drawEye(); } else eyeMap.fitRoute(); });

let atcAt = 0, polling = false, timer = 0;
async function poll() {
  clearTimeout(timer);
  if (hasLive && user && cs && !polling && !document.hidden && ['live', 'eye'].includes(view)) {
    polling = true;
    const wantAtc = Date.now() - atcAt > 20000; if (wantAtc) atcAt = Date.now();
    await Promise.all([refreshPlanes(), wantAtc && refreshAtc()]); polling = false;
    // A new person took over an airport we had learned: start that airport again.
    for (const icao of [flight.from, flight.to]) {
      const now = controllersAt(icao).map((c) => c.holder).sort().join(','), p = profile(icao);
      if (now && p.controller && p.controller !== now && !now.split(',').some((n) => p.controller.split(',').includes(n))) { profiles[icao] = { ...newProfile(), controller: now, changed: true }; save('rb.profiles', profiles); drawNow(); }
      else if (now) p.controller = now;
    }
    if (view === 'live') { drawTop(); drawLearn(); } if (view === 'eye') drawEye();
  }
  timer = setTimeout(poll, view === 'eye' ? 5000 : 15000);
}
document.addEventListener('visibilitychange', () => !document.hidden && poll());

/* ---------- start ---------- */
$('preview').hidden = !IS_LOCAL; $('tab-map').hidden = !hasLive;
document.fonts?.ready.then(() => { eyeMap.draw(); planMap.draw(); });
finishSignIn().then((u) => (u ? enter(u) : go('signin'))).catch((e) => { go('signin'); $('signin-msg').textContent = e.message; }).finally(poll);
