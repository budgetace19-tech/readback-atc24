// Turns what was heard into plain instructions. No network, no DOM: see tests/atc.test.mjs.
import { AIRPORTS, AIRLINES, POSITIONS } from './data.js';
import { FIXES } from './fixes.js';

/* ---------- text helpers ---------- */
export const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length];
}
export const alike = (a, b) => (a && b ? 1 - distance(a, b) / Math.max(a.length, b.length) : 0);

const DIGITS = { zero: 0, oh: 0, one: 1, two: 2, three: 3, tree: 3, four: 4, fower: 4, five: 5, fife: 5, six: 6, seven: 7, eight: 8, nine: 9, niner: 9 };
const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const LETTERS = { alpha: 'A', alfa: 'A', bravo: 'B', charlie: 'C', charley: 'C', delta: 'D', echo: 'E', foxtrot: 'F', golf: 'G', hotel: 'H', india: 'I',
  juliet: 'J', juliett: 'J', kilo: 'K', lima: 'L', mike: 'M', november: 'N', oscar: 'O', papa: 'P', quebec: 'Q', romeo: 'R', sierra: 'S',
  tango: 'T', uniform: 'U', victor: 'V', whiskey: 'W', whisky: 'W', xray: 'X', yankee: 'Y', zulu: 'Z' };

// Mistakes speech recognition commonly makes with radio phrases.
const FIXUPS = [
  [/\b(?:squak|squack|squat|squawking|squad|sqwk)\b/g, 'squawk'], [/\bclear(?= (?:to|for|touch|take|ils|visual))/g, 'cleared'],
  [/\bhold(?:ing)? (?:shot|sure|shorts|shore)\b/g, 'hold short'], [/\b(?:run way|runaway|one way|wrong way)(?= (?:\d|zero|one|two|three))/g, 'runway'],
  [/\btake[ -]off\b/g, 'takeoff'], [/\b(?:line|lined|lying) up (?:and|in|on) (?:wait|weight|way)\b/g, 'line up and wait'],
  [/\bpush ?-?back\b/g, 'pushback'], [/\btaxi ?way\b/g, 'taxiway'], [/\btaxy\b/g, 'taxi'], [/\bwin(?= (?:\d|two|three|one|zero))/g, 'wind'], [/\btaxing\b/g, 'taxiing'],
  [/\bgo[ -]around\b/g, 'go around'], [/\bq ?n ?h\b/g, 'qnh'], [/\bx[ -]ray\b/g, 'xray'], [/\bread ?back\b/g, 'readback'],
  [/\bstart[ -]up\b/g, 'startup'], [/\bflight levels?\b|\bfl(?= ?\d)/g, 'flight level '], [/\b(?:centre)\b/g, 'center'], [/\bstand[ -]by\b/g, 'standby'],
];

/** "Hard one five eight one, taxi via Alpha" -> "hard 1581 , taxi via A" */
export function normalise(text) {
  // Keep taxiway letters that arrive already written as capitals ("via A, B2").
  const marked = text.replace(/\b([A-Z]\d{1,2})\b/g, '§$1§').replace(/(\bvia |\btaxiway |\band |, )([A-HJ-Z])(?=[\s,.;]|$)/gi, (m, a, b) => (b === b.toUpperCase() ? `${a}§${b}§` : m));
  let s = marked.split('§').map((p, i) => (i % 2 ? `§${p}§` : plain(p))).join('');
  s = s.replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/(\d)-(?=\d)/g, '$1').replace(/(\d{1,2})-?(left|right|center|centre)\b/g, '$1 $2');
  s = s.replace(/([a-z])-(?=[a-z0-9])/g, '$1 ').replace(/([a-z]{2,})(\d)/g, '$1 $2');
  for (const [re, to] of FIXUPS) s = s.replace(re, to);
  s = s.replace(/\.(?!\d)|[!?;:]/g, ' ; ').replace(/,/g, ' , ').replace(/[^\w§.;, ]/g, ' ');

  const out = [];
  let cur = '', total = 0, big = false, tens = false;
  const flush = () => {
    if (cur || big) out.push(big ? String(total + Number(cur || 0)) : cur.replace(/\.$/, ''));
    cur = ''; total = 0; big = false; tens = false;
  };
  const push = (d) => {
    if (cur && !cur.includes('.') && !big && cur.length + d.length > 4) flush();
    cur += d;
  };
  const toks = s.split(/\s+/).filter(Boolean);
  toks.forEach((t, i) => {
    if (t in DIGITS) {
      if (tens && DIGITS[t]) cur = cur.slice(0, -1) + DIGITS[t]; else push(String(DIGITS[t]));
      tens = false;
    } else if (t in TEENS) { push(String(TEENS[t])); tens = false; }
    else if (t in TENS) { push(String(TENS[t])); tens = true; }
    else if (/^\d+$/.test(t)) { push(t); tens = false; }
    else if (/^\d+\.\d+$/.test(t)) { flush(); out.push(t); }
    else if (t === 'hundred' && cur) { total += Number(cur) * 100; cur = ''; big = true; tens = false; }
    else if (t === 'thousand' && (cur || big)) { total = (total + Number(cur || 0)) * 1000; cur = ''; big = true; tens = false; }
    else if ((t === 'decimal' || t === 'point' || t === 'dot') && /^\d{3}$/.test(cur) && /^\d|^(zero|oh|one|two|three|tree|four|five|fife|six|seven|eight|nine|niner)/.test(toks[i + 1] || '')) { cur += '.'; tens = false; }
    else { flush(); out.push(t in LETTERS ? LETTERS[t] : t.replace(/§/g, '')); }
  });
  flush();

  return out.join(' ')
    .replace(/\b(\d{1,2}) (left|right|write|rite|center)\b/g, (m, n, side) => (Number(n) >= 1 && Number(n) <= 36 ? n + { l: 'L', r: 'R', w: 'R', c: 'C' }[side[0]] : m))
    .replace(/\b(\d{1,2})([lrc])\b/g, (m, n, x) => (Number(n) <= 36 ? n + x.toUpperCase() : m))
    .replace(/\b([A-Z]) (\d{1,2})(?= |$)(?! (?:feet|knots))/g, '$1$2')
    .replace(/\b0(\d[LRC]?)\b(?=.*)/g, (m, r, at, all) => (/runway $/.test(all.slice(0, at)) ? r : m))
    .replace(/\s+/g, ' ').trim();
}

/* ---------- callsigns ---------- */
/** EZY1581, HARD1581, "hard 1581" and "Hard-1581" all give the same callsign. */
export function parseCallsign(input) {
  const m = /^([A-Z ]*[A-Z])[\s-]*(\d{1,4}[A-Z]{0,2})$/.exec(plain(input).toUpperCase().trim());
  if (!m) return null;
  const word = m[1].replace(/\s+/g, '').toLowerCase();
  const line = AIRLINES.find(([code, name]) => code.toLowerCase() === word || plain(name).replace(/\s/g, '') === word);
  const name = line ? line[1] : m[1][0] + m[1].slice(1).toLowerCase();
  const names = new Set([word, plain(name).replace(/\s/g, '')]);
  if (line) { names.add(line[0].toLowerCase()); line[2].split(' ').filter(Boolean).forEach((n) => names.add(n)); }
  return { code: line ? line[0] : m[1], name, number: m[2], known: !!line, names: [...names],
    written: `${line ? line[0] : m[1].replace(/\s/g, '')}${m[2]}`, spoken: `${name} ${m[2]}` };
}

const NOT_CALLSIGN = /\b(runway|squawk|heading|level|qnh|altimeter|contact|at|to|maintain|speed|climb|descend|stand|gate|wind|on|and|than|number|point|taxiway|feet|via|degrees)$/;

/** Who is this line for? -> {who:'you'|'maybe'|'other'|'none', heard} */
export function whoFor(canon, cs) {
  let best = { who: 'none', heard: '' };
  const rank = { none: 0, other: 1, maybe: 2, you: 3 };
  const take = (who, heard) => { if (rank[who] > rank[best.who]) best = { who, heard }; };
  const num = cs.number.replace(/[A-Z]+$/, '');
  for (const m of canon.matchAll(/\b(\d{1,4})\b/g)) {
    const before = canon.slice(0, m.index).trimEnd();
    if (NOT_CALLSIGN.test(before) || /^ ?(?:feet|knots|degrees|minutes|miles)/.test(canon.slice(m.index + m[1].length))) continue;
    const words = before.split(' ').filter(Boolean);
    const last = words.at(-1) || '';
    const one = /^[a-z]+$/.test(last) ? last : '';
    const two = one && /^[a-z]+$/.test(words.at(-2) || '') ? words.at(-2) + one : '';
    const near = (names) => Math.max(0, ...names.map((n) => Math.max(alike(one, n), alike(two, n))));
    const mine = near(cs.names);
    const others = one ? Math.max(0, ...AIRLINES.filter((l) => l[0] !== cs.code).map((l) => near([plain(l[1]).replace(/\s/g, ''), ...l[2].split(' ').filter((w) => w.length > 4)]))) : 0;
    const heard = `${one} ${m[1]}`.trim();
    if (m[1] === num) {
      if (mine >= 0.6 && mine >= others) take('you', heard);
      else if (others >= 0.8) take('other', heard);
      else take(num.length >= 3 && !one ? 'you' : 'maybe', heard);
    } else if (mine >= 0.75 && num.length >= 3 && (distance(m[1], num) === 1 || (m[1].length >= 2 && num.endsWith(m[1])))) take('maybe', heard);
    else if (others >= 0.8 || mine >= 0.75) take('other', heard);
  }
  return best;
}

/* ---------- places ---------- */
export function findAirport(words) {
  const w = plain(words).trim();
  let best = null, score = 0.74;
  for (const [icao, a] of Object.entries(AIRPORTS)) {
    for (const n of [plain(a.name), ...a.also]) {
      const s = w === n || new RegExp(`\\b${n}\\b`).test(w) ? 1 : alike(w, n);
      if (s > score) { best = icao; score = s; }
    }
  }
  return best;
}
const STATION = 'delivery|clearance|ground|tower|approach|departure|director|control|center|radar';
const STATION_KEY = { delivery: 'DEL', clearance: 'DEL', ground: 'GND', tower: 'TWR', approach: 'APP', departure: 'APP', director: 'APP', control: 'CTR', center: 'CTR', radar: 'CTR' };

/** "rockford tower" anywhere in a line -> {icao, position} */
export function findStation(canon) {
  for (const m of canon.matchAll(new RegExp(`((?:[a-z]+ ){1,3})(${STATION})\\b`, 'g'))) {
    const icao = findAirport(m[1].trim().split(' ').slice(-2).join(' ')) || findAirport(m[1].trim().split(' ').at(-1));
    if (icao) return { icao, position: STATION_KEY[m[2]] };
  }
  return null;
}
function findFix(word) {
  const w = word.toUpperCase();
  let best = null, score = 0.79;
  for (const [n] of FIXES) { const s = alike(w, n); if (s > score) { best = n; score = s; } }
  return best;
}

/* ---------- instructions ---------- */
const side = (r) => r.replace('L', ' left').replace('R', ' right').replace('C', ' center');
const commas = (n) => Number(n).toLocaleString('en-US');
const freq = (f) => (f.includes('.') ? f : f.length > 3 ? `${f.slice(0, 3)}.${f.slice(3)}` : f);

/**
 * @returns list of {kind, do, sign?, signType?, note?, say?, urgent?}
 * signType follows real airfield signs: runway (red), taxiway (yellow), info (plain).
 */
export function readInstructions(canon, { airport } = {}) {
  const found = [];
  const add = (m, item) => found.push({ at: m.index, ...item });
  const when = (re, fn) => { const m = re.exec(canon); if (m && !/\b(?:not|negative|don t)(?: \w+)? $/.test(canon.slice(0, m.index))) fn(m); return m; };
  const all = (re, fn) => { for (const m of canon.matchAll(re)) fn(m); };
  const RWY = '(\\d{1,2}[LRC]?)\\b';
  const rwyIn = () => (/\brunway (\d{1,2}[LRC]?)\b/.exec(canon) || [])[1];
  const known = AIRPORTS[airport]?.runways || [];
  const rwyNote = (r) => (r && !/[LRC]$/.test(r) && known.some((k) => k !== r && k.replace(/[LRC]$/, '') === r) ? 'Left, right or center was not heard. Ask ATC which one.' : undefined);

  when(/\bgo around\b/, (m) => add(m, { kind: 'go-around', do: 'Go around. Climb away now, do not land.', say: 'going around', urgent: true }));
  const cancelled = when(/\b(?:cancel takeoff|stop immediately|abort takeoff|takeoff clearance cancelled)\b/, (m) => add(m, { kind: 'stop', do: 'Stop. Do not take off.', say: 'stopping', urgent: true }));

  when(/\bcleared (?:ifr )?to (?!land|take|cross|enter)(?:the )?([a-z ]+?)(?= airport| via| as| ,| ;| climb| squawk| on| runway| initial|$)/, (m) => {
    const icao = findAirport(m[1]);
    if (icao) add(m, { kind: 'clearance', do: `You are cleared to ${AIRPORTS[icao].name}.`, sign: icao, say: `cleared to ${AIRPORTS[icao].name}${/as filed/.test(canon) ? ' as filed' : ''}` });
  });
  when(/\b(?:pushback|push|startup)\b(?:(?! ;).)*\bapproved\b|\bcleared (?:to|for) push\w*|\b(?:approved|cleared) (?:for )?(?:the )?(?:pushback|push|startup)\b|\bpush(?:back)? and start at your discretion\b/, (m) => {
    const push = /push/.test(canon), start = /\bstart/.test(canon);
    const face = /\bfac(?:e|ing) (north ?east|north ?west|south ?east|south ?west|north|south|east|west|left|right)/.exec(canon);
    const what = push && start ? 'push back and start engines' : push ? 'push back' : 'start engines';
    add(m, { kind: 'push', do: `You can ${what}${face ? `. Face ${face[1]}` : ''}.`, say: `${push && start ? 'push and start' : push ? 'pushback' : 'startup'} approved${face ? `, facing ${face[1]}` : ''}` });
  });

  // Taxi. The route stops at the next separate instruction.
  when(/\b(?:taxi|continue)(?:ing)?\b(?! (?:approach|descent|climb|position))(?:(?!\b(?:hold short|cross|contact|give way|monitor|hold position|line up)\b).)*/, (m) => {
    const route = (/\bvia (.*)/.exec(m[0]) || /\btaxiway (.*)/.exec(m[0]) || [])[1] || '';
    const ways = route.match(/\b[A-Z]{1,2}\d{0,2}\b/g) || [];
    const rwy = (new RegExp(`\\brunway ${RWY}`).exec(m[0]) || [])[1];
    const gate = (/\b(stand|gate|parking|ramp|apron) ?((?:[A-Z]\d{0,2}|\d{1,3}[A-Z]?)\b)?/.exec(m[0]) || []);
    const point = (/\bholding point ([A-Z]\d{0,2})\b/.exec(m[0]) || [])[1];
    if (!ways.length && !rwy && !gate[0] && !point) return;
    const gateName = gate[0] ? `${gate[1]}${gate[2] ? ` ${gate[2]}` : ''}` : '';
    const to = point ? `holding point ${point}${rwy ? `, runway ${side(rwy)}` : ''}` : rwy ? `runway ${side(rwy)}` : gateName;
    add(m, { kind: 'taxi', do: to ? `Taxi to ${gateName && !rwy && !point ? `the ${to}` : to}${ways.length ? ', using' : ''}${ways.length ? ` ${ways.join(', then ')}` : ''}.` : `Taxi using ${ways.join(', then ')}.`,
      sign: rwy || ways[0] || gate[2], signType: rwy ? 'runway' : 'taxiway', ways, note: [rwyNote(rwy), rwy ? 'Stop before the runway.' : ''].filter(Boolean).join(' ') || undefined,
      say: `taxi${to ? ` ${to}` : ''}${ways.length ? ` via ${ways.join(', ')}` : ''}` });
  });
  all(new RegExp(`\\bhold(?:ing)? short(?: of)?(?: the)?(?: taxiway)? (?:runway )?(\\d{1,2}[LRC]?|[A-Z]\\d{0,2})\\b|\\bhold(?:ing)? short(?: of the runway)?\\b(?! (?:of|runway|\\d|[A-Z]))`, 'g'), (m) => {
    const t = m[1], isR = t && /^\d/.test(t);
    add(m, { kind: 'hold', do: t ? `Stop before ${isR ? `runway ${side(t)}` : `taxiway ${t}`}. Do not cross it.` : 'Stop before the runway.', sign: t, signType: isR ? 'runway' : 'taxiway',
      say: `hold short ${t ? (isR ? `runway ${side(t)}` : `of ${t}`) : 'of the runway'}` });
  });
  when(/\bhold (?:your )?position\b/, (m) => add(m, { kind: 'hold', do: 'Stop where you are.', say: 'holding position' }));
  when(/\bgive way to (?:the )?([^;,]+)/, (m) => add(m, { kind: 'hold', do: `Let the other plane go first: ${m[1].trim()}.`, say: `giving way to ${m[1].trim()}` }));
  all(new RegExp(`\\bcross(?:ing)? (?:runway )?${RWY}`, 'g'), (m) => add(m, { kind: 'taxi', do: `Cross runway ${side(m[1])}.`, sign: m[1], signType: 'runway', say: `cross runway ${side(m[1])}` }));
  when(/\bline up and wait\b|\bline up(?! and)\b/, (m) => {
    const r = rwyIn();
    add(m, { kind: 'lineup', do: `Go onto ${r ? `runway ${side(r)}` : 'the runway'} and wait. Do not take off yet.`, sign: r, signType: 'runway', note: rwyNote(r), say: `line up and wait${r ? ` runway ${side(r)}` : ''}` });
  });
  if (!cancelled) when(/\bcleared (?:for )?(?:an? )?(?:immediate )?takeoff\b/, (m) => {
    const r = rwyIn();
    add(m, { kind: 'takeoff', do: `Take off now${r ? ` from runway ${side(r)}` : ''}.`, sign: r, signType: 'runway', note: rwyNote(r), say: `cleared for takeoff${r ? ` runway ${side(r)}` : ''}` });
  });
  when(/\bcleared (?:to land|touch and go|for (?:the )?(?:touch and go|option))\b/, (m) => {
    const r = rwyIn(), tg = !/to land/.test(m[0]);
    add(m, { kind: 'land', do: tg ? `You can touch down and take off again${r ? `, runway ${side(r)}` : ''}.` : `Land on ${r ? `runway ${side(r)}` : 'the runway'}.`, sign: r, signType: 'runway', note: rwyNote(r), say: `${tg ? 'cleared touch and go' : 'cleared to land'}${r ? ` runway ${side(r)}` : ''}` });
  });
  when(/\bcleared (?:for )?(?:the )?(ils|visual|rnav|vor)?(?: approach)?(?: for)?(?: runway)?(?: \d{1,2}[LRC]?)?(?: approach)?/, (m) => {
    if (!/approach|ils|visual|rnav|vor/.test(m[0])) return;
    const r = rwyIn(), type = { ils: 'ILS ', visual: 'visual ', rnav: 'RNAV ', vor: 'VOR ' }[m[1]] || '';
    add(m, { kind: 'approach', do: `Fly the ${type}approach${r ? ` to runway ${side(r)}` : ''}. Wait for a separate landing clearance.`, sign: r, signType: 'runway', say: `cleared ${type}approach${r ? ` runway ${side(r)}` : ''}` });
  });
  when(/\bcontinue (?:the )?approach\b/, (m) => add(m, { kind: 'approach', do: 'Keep coming in. You are not cleared to land yet.', say: 'continue approach' }));
  when(new RegExp(`\\bexpect (?:the )?(?:(?:ils|visual|rnav|vectors)(?: for)?(?: the)?(?: approach)? )?(?:runway )${RWY}`), (m) => add(m, { kind: 'info', do: `Plan for runway ${side(m[1])}.`, sign: m[1], signType: 'runway', say: `expecting runway ${side(m[1])}` }));
  when(/\b(?:vacate|exit)(?: the)?(?: runway)? ?(left|right)?(?: ?(?:via|on|at|onto)? ?(?:taxiway )?([A-Z]\d{0,2})\b)?/, (m) => add(m, { kind: 'taxi', do: `Leave the runway${m[1] ? ` to the ${m[1]}` : ''}${m[2] ? ` at ${m[2]}` : ''}.`, sign: m[2], signType: 'taxiway', say: `vacate${m[1] ? ` ${m[1]}` : ''}${m[2] ? ` via ${m[2]}` : ''}` }));

  // Flying
  const LEVEL = '(?:(?:and|maintain|to|altitude|initially|initial|via sid|climb|descend|,|of|an|up|down|is) )*(flight level )?(\\d{1,5})\\b(?! (?:degrees|knots|decimal))(?!\\.)( feet)?';
  when(new RegExp(`\\b(climb|descend|initial climb|initial altitude|initially|maintain) ${LEVEL}`), (m) => {
    if (/speed $/.test(canon.slice(0, m.index))) return;
    const n = m[3], fl = !!m[2];
    if (!fl && !m[4] && Number(n) < 500) return;
    const verb = /climb|initial/.test(m[0]) ? 'Climb' : /descend/.test(m[0]) ? 'Descend' : 'Stay at';
    const level = fl ? `flight level ${n}` : `${commas(n)} feet`;
    add(m, { kind: 'level', do: `${verb === 'Stay at' ? verb : `${verb} to`} ${level}${fl ? ` (${commas(Number(n) * 100)} feet)` : ''} and stay there.`.replace(/^(Stay at .*) and stay there/, '$1'), sign: fl ? `FL${n}` : commas(n), say: `${verb === 'Stay at' ? 'maintain' : verb.toLowerCase()} ${level}` });
  });
  when(/\bexpect (?:flight level )(\d{2,3})/, (m) => add(m, { kind: 'info', do: `Expect flight level ${m[1]} later. Do not climb to it yet.`, sign: `FL${m[1]}` }));
  when(/\b(?:(?:turn|fly|continue) )?(left|right)?(?: turn)? ?(?:onto )?heading (\d{1,3})\b/, (m) => {
    const h = m[2].padStart(3, '0');
    add(m, { kind: 'heading', do: `${m[1] ? `Turn ${m[1]} to` : 'Fly'} heading ${h}.`, sign: `${h}°`, say: `${m[1] ? `${m[1]} ` : ''}heading ${h}` });
  });
  when(/\b(?:fly|maintain|continue)? ?runway heading\b/, (m) => add(m, { kind: 'heading', do: 'After takeoff, fly straight ahead.', say: 'runway heading' }));
  when(/\b(?:proceed |fly |cleared )?direct (?:to )?(?!to\b)([a-z]{3,})\b/, (m) => {
    const fix = findFix(m[1]);
    add(m, { kind: 'heading', do: `Fly straight to ${fix || m[1].toUpperCase()}.`, sign: fix || m[1].toUpperCase(), note: fix ? undefined : 'Not a waypoint I know. Check the name.', say: `direct ${fix || m[1].toUpperCase()}` });
  });
  when(/\b(?:(reduce|increase|maintain)(?: your)? )?speed (?:to )?(?:of )?(\d{2,3})\b|\b(reduce|increase|maintain) (?:to )?(\d{2,3}) knots/, (m) => {
    const v = m[1] || m[3] || 'maintain', k = m[2] || m[4];
    add(m, { kind: 'speed', do: `${{ reduce: 'Slow down to', increase: 'Speed up to', maintain: 'Fly at' }[v]} ${k} knots.`, sign: `${k} kt`, say: `speed ${k} knots` });
  });
  when(/\bsquawk(?: code)? (\d{3,4})\b/, (m) => add(m, { kind: 'squawk', do: `Set squawk ${m[1]}.`, sign: m[1], note: m[1].length < 4 || /[89]/.test(m[1]) ? 'A squawk has four numbers from 0 to 7, so this was misheard. Ask ATC to say it again.' : undefined, say: `squawk ${m[1]}` }));
  when(/\bsquawk (ident|standby|normal|mode C)\b/i, (m) => add(m, { kind: 'squawk', do: `Set squawk ${m[1]}.`, say: `squawk ${m[1]}` }));

  // Who to talk to next
  when(new RegExp(`\\b(contact|monitor|switch to|over to) (?:to )?((?:[a-z]+ ){0,3}?)(${STATION})\\b(?:(?: on| at| ,| frequency)* (\\d[\\d. ]*(?:(?:decimal|point) [\\d ]*\\d)?))?`), (m) => {
    const pos = STATION_KEY[m[3]], icao = findAirport(m[2]) || airport, listed = AIRPORTS[icao]?.freq[pos];
    const raw = m[4] ? freq(m[4].trim()) : '', f = /^1[123]\d\.\d{1,3}$/.test(raw) ? raw : '';
    const differs = f && listed && Number(f) !== Number(listed);
    const name = `${AIRPORTS[icao]?.name ? `${AIRPORTS[icao].name} ` : ''}${POSITIONS[pos]}`;
    const listen = m[1] === 'monitor';
    add(m, { kind: 'contact', do: `${listen ? 'Switch to and listen to' : 'Talk to'} ${name}${f ? ` on ${f}` : ''} next.${listen ? ' Wait for them to call you.' : ''}`, sign: f || pos, note: raw && !f ? `The frequency was not clear.${listed ? ` It is usually ${listed}.` : ' Ask ATC to say it again.'}` : listed && (!f || differs) ? `Their usual frequency is ${listed}.` : undefined, say: `${listen ? 'monitor' : 'contact'} ${name}${f ? ` ${f}` : ''}` });
  });
  when(/\bfrequency change approved\b/, (m) => add(m, { kind: 'contact', do: 'You can leave this channel.', say: 'frequency change approved' }));

  // Smaller things
  when(/\b(?:qnh|altimeter)(?: is)? (\d{3,4})\b/, (m) => add(m, { kind: 'info', do: `Set altimeter to ${m[1]}.`, sign: m[1], say: `QNH ${m[1]}` }));
  when(/\byou(?: are| re)? number (\d)\b|\bnumber (\d)\b/, (m) => add(m, { kind: 'info', do: `You are number ${m[1] || m[2]} in line.`, say: `number ${m[1] || m[2]}` }));
  when(/\breport ([^;,]+)/, (m) => add(m, { kind: 'info', do: `Tell ATC when: ${m[1].trim()}.`, say: 'wilco' }));
  when(/(?<!\bi )\bsay again\b/, (m) => add(m, { kind: 'info', do: 'ATC did not hear you. Say your last message again.' }));
  when(/\breadback (?:is )?correct\b/, (m) => add(m, { kind: 'info', do: 'Your readback was right. Nothing to say back.' }));
  when(/\breadback (?:is )?incorrect\b|\bnegative\b/, (m) => add(m, { kind: 'info', do: 'ATC said no, or your readback was wrong. Listen for the correction.', urgent: true }));
  when(/\bstandby\b/, (m) => add(m, { kind: 'info', do: 'Wait. ATC will call you back. Do not reply.' }));
  when(/\bradar contact\b|\bidentified\b/, (m) => add(m, { kind: 'info', do: 'ATC can see you on radar.' }));
  when(/\bwind (?:is )?(\d{3})(?: degrees)?(?: at)? ?(\d{1,2})\b/, (m) => add(m, { at: 9999, kind: 'info', do: `Wind from ${m[1]} at ${Number(m[2])} knots.` }));

  return found.sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || a.at - b.at)
    .filter((x, i, l) => l.findIndex((y) => y.do === x.do) === i).map(({ at, ...x }) => x);
}

export function readback(items, cs) {
  const said = items.map((i) => i.say).filter(Boolean);
  if (!said.length) return '';
  const s = said.join(', ');
  return `${s[0].toUpperCase()}${s.slice(1)}, ${cs.spoken}.`;
}

/** One heard line -> everything the screen needs. */
export function understand(text, cs, ctx = {}) {
  const canon = normalise(text);
  const { who, heard } = whoFor(canon, cs);
  const items = readInstructions(canon, ctx);
  return { text, canon, who, heard, items, station: findStation(canon), readback: readback(items, cs) };
}

/** Unfinished steps that still matter after a newer call. */
const REPLACES = { 'go-around': '*', stop: 'takeoff lineup', clearance: 'clearance', push: 'push', taxi: 'taxi hold push', hold: 'hold', lineup: 'taxi hold push lineup contact', takeoff: 'taxi hold push lineup contact takeoff',
  land: 'land approach contact', approach: 'approach', level: 'level', heading: 'heading', speed: 'speed', squawk: 'squawk', contact: 'contact' };
export function carryOver(old, fresh) {
  const gone = fresh.map((i) => REPLACES[i.kind] || '').join(' ');
  if (gone.includes('*')) return [];
  return old.filter((i) => i.kind !== 'info' && !gone.split(' ').includes(i.kind)).slice(-4);
}

/* ---------- learning a controller ---------- */
export const newProfile = () => ({ secs: 0, lines: 0, words: 0, speech: 0, pauses: [], levels: [], ways: {}, rwys: {}, controller: '', at: Date.now() });

/** Adds one line to what is known about this controller. */
export function learn(p, canon, { seconds = 0, pause = 0, level = 0 } = {}) {
  p.lines++; p.words += canon.split(' ').length; p.speech += seconds; p.at = Date.now();
  if (pause) p.pauses = [...p.pauses, pause].slice(-60);
  if (level) p.levels = [...p.levels, level].slice(-60);
  for (const m of canon.matchAll(/\brunway (\d{1,2}[LRC]?)\b/g)) p.rwys[m[1]] = (p.rwys[m[1]] || 0) + 1;
  for (const m of canon.matchAll(/\b[A-Z]\d{0,2}\b/g)) p.ways[m[0]] = (p.ways[m[0]] || 0) + 1;
}
const mid = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];
/** How the listener should behave for this controller. */
export function tuning(p) {
  const pauses = [...p.pauses].sort((a, b) => a - b);
  const longPause = pauses.length >= 5 ? pauses[Math.floor(pauses.length * 0.9)] : 0.65;
  return { silence: Math.min(1.5, Math.max(0.7, longPause + 0.25)), floor: p.levels.length >= 5 ? mid(p.levels) * 0.12 : 0,
    pace: p.speech > 5 ? Math.round((p.words / p.speech) * 60) : 0 };
}
