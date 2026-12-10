// One map, used by the live map (planes) and the flight plan maker (route).
import { AIRPORTS } from './data.js';
import { FIXES } from './fixes.js';
import { CHART, PRINTED, ADDED } from './chart.js';
import { spot } from './trip.js';
const point = (n) => { const a = AIRPORTS[n]; if (a) return a.x === null ? null : [a.x, a.y]; const f = FIXES.find((x) => x[0] === n); return f ? [f[1], f[2]] : null; };

/** Picks waypoints printed on the chart that lie close to the straight line between two airports. */
export function suggestRoute(from, to) {
  const a = spot(from), b = spot(to);
  if (!a || !b || from === to) return [];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
  const near = FIXES.filter(([n]) => PRINTED[n]).map(([n]) => { const [x, y] = PRINTED[n]; return { n, along: (x - a[0]) * ux + (y - a[1]) * uy, off: Math.abs((x - a[0]) * uy - (y - a[1]) * ux) }; })
    .filter((f) => f.along > len * 0.12 && f.along < len * 0.9 && f.off < Math.min(65, len * 0.15));
  const steps = Math.min(5, Math.max(1, Math.round(len / 140))), out = [];
  for (let i = 0; i < steps; i++) {
    const lo = len * (0.12 + (0.78 * i) / steps), hi = len * (0.12 + (0.78 * (i + 1)) / steps);
    const best = near.filter((f) => f.along >= lo && f.along < hi).sort((p, q) => p.off - q.off)[0];
    if (best) out.push(best.n);
  }
  return out;
}

export class FlightMap {
  /** chart: draw on the official PTFS chart, in chart positions, instead of live aircraft positions. */
  constructor(canvas, { onPick, chart } = {}) {
    this.pt = chart ? spot : point; this.s = chart ? 0.0125 : 1;
    if (chart) { this.img = new Image(); this.img.onload = () => this.draw(); this.img.src = CHART.src; }
    this.c = canvas; this.g = canvas.getContext('2d'); this.view = null; this.planes = []; this.route = []; this.staffed = new Set(); this.onPick = onPick;
    this.ro = new ResizeObserver(() => this.draw()); this.ro.observe(canvas);
    const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const fingers = new Map(); let moved = 0;
    canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, at(e)); if (fingers.size === 1) moved = 0; });
    canvas.addEventListener('pointermove', (e) => {
      const was = fingers.get(e.pointerId); if (!was || !this.view) return;
      const now = at(e), dx = now[0] - was[0], dy = now[1] - was[1];
      if (fingers.size === 2) {
        const other = [...fingers].find(([id]) => id !== e.pointerId)[1];
        this.zoom(Math.hypot(now[0] - other[0], now[1] - other[1]) / Math.max(1, Math.hypot(was[0] - other[0], was[1] - other[1])), other); moved = 99;
      } else { this.view.x -= dx / this.view.k; this.view.y -= dy / this.view.k; moved += Math.abs(dx) + Math.abs(dy); this.draw(); }
      fingers.set(e.pointerId, now);
    });
    canvas.addEventListener('pointerup', (e) => {
      const p = at(e); fingers.delete(e.pointerId);
      if (moved < 6 && this.onPick) {
        const hit = this.planes.map((q) => [q, Math.hypot(this.X(q.x) - p[0], this.Y(q.y) - p[1])]).sort((a, b) => a[1] - b[1])[0];
        this.onPick(hit && hit[1] < 26 ? hit[0].callsign : null);
      }
    });
    canvas.addEventListener('pointercancel', (e) => fingers.delete(e.pointerId));
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * 0.0015), at(e)); }, { passive: false });
  }
  X(x) { return (x - this.view.x) * this.view.k + this.w / 2; }
  Y(y) { return (y - this.view.y) * this.view.k + this.h / 2; }
  fit(points) {
    const ps = points.filter(Boolean); if (!ps.length || !this.c.clientWidth) return;
    const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    this.view = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.min((this.c.clientWidth - 110) / Math.max(6000 * this.s, x1 - x0), (this.c.clientHeight - 80) / Math.max(6000 * this.s, y1 - y0)) };
    this.draw();
  }
  fitAll() { this.fit(this.img ? [[CHART.x + 40, CHART.y + 30], [CHART.x + CHART.w - 40, CHART.y + CHART.h - 30]] : Object.keys(AIRPORTS).map(point)); }
  fitRoute() { const p = this.route.map(this.pt).filter(Boolean); if (p.length > 1) this.fit(p); else this.fitAll(); }
  zoom(f, [px, py] = [this.w / 2, this.h / 2]) {
    if (!this.view) return; const v = this.view, k = Math.min(0.12 / this.s / (this.img ? 2.4 : 1), Math.max(0.002 / this.s, v.k * f));
    v.x += (px - this.w / 2) * (1 / v.k - 1 / k); v.y += (py - this.h / 2) * (1 / v.k - 1 / k); v.k = k; this.draw();
  }
  draw() {
    const { c, g } = this, w = c.clientWidth, h = c.clientHeight, d = devicePixelRatio || 1;
    if (!w || !h) return;
    this.w = w; this.h = h;
    if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
    if (!this.view) { (this.route.length > 1 ? this.fitRoute() : this.fitAll()); if (this.view) return; }
    const css = getComputedStyle(c), col = (n) => css.getPropertyValue(n).trim();
    const ink = col('--map-ink'), dim = col('--map-dim'), you = col('--yellow'), stop = col('--red'), go = col('--map-go');
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); g.lineJoin = 'round';
    if (this.img) { g.fillStyle = '#86b9e4'; g.fillRect(0, 0, w, h); if (this.img.naturalWidth) g.drawImage(this.img, this.X(CHART.x), this.Y(CHART.y), CHART.w * this.view.k, CHART.h * this.view.k); }
    const boxes = [];
    const label = (t, x, y, color, font, must) => {
      g.font = font; const tw = g.measureText(t).width; let lx = x + 9, ly = y + 4;
      if (lx + tw > w - 4) lx = x - 9 - tw;
      const b = [lx - 2, ly - 13, lx + tw + 2, ly + 4];
      if (!must && boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) return;
      boxes.push(b); g.lineWidth = 4; g.strokeStyle = this.img ? '#fff' : col('--map'); g.strokeText(t, lx, ly); g.fillStyle = color; g.fillText(t, lx, ly);
    };
    const rp = this.route.map((n) => [n, this.pt(n)]).filter((p) => p[1]);
    if (rp.length > 1) {
      g.beginPath(); rp.forEach(([, p], i) => g[i ? 'lineTo' : 'moveTo'](this.X(p[0]), this.Y(p[1])));
      g.strokeStyle = '#17191a'; g.lineWidth = 8; g.stroke(); g.strokeStyle = you; g.lineWidth = 4; g.stroke();
      rp.forEach(([n, p]) => { if (!AIRPORTS[n]) { g.fillStyle = you; g.strokeStyle = '#17191a'; g.lineWidth = 2; g.beginPath(); g.arc(this.X(p[0]), this.Y(p[1]), 6, 0, 7); g.fill(); g.stroke(); if (!this.img || this.view.k < 0.75 || ADDED[n]) label(n, this.X(p[0]), this.Y(p[1]), this.img ? '#17191a' : ink, '700 14px Overpass, sans-serif', true); } });
    }
    if (this.img) { // the chart already prints every name, so only mark the two ends
      for (const [n, p] of rp) if (AIRPORTS[n]) { const x = this.X(p[0]), y = this.Y(p[1]); g.fillStyle = you; g.strokeStyle = '#17191a'; g.lineWidth = 2.5; g.fillRect(x - 7, y - 7, 14, 14); g.strokeRect(x - 7, y - 7, 14, 14); label(AIRPORTS[n].name, x + 3, y, '#17191a', '800 17px Overpass, sans-serif', true); }
      return;
    }
    for (const p of this.planes) {
      const x = this.X(p.x), y = this.Y(p.y); if (x < -30 || y < -30 || x > w + 30 || y > h + 30) continue;
      const mine = p.callsign === this.mine, on = p.callsign === this.picked, s = mine || on ? 1.5 : 1.05;
      g.save(); g.translate(x, y); g.rotate((p.heading * Math.PI) / 180); g.scale(s, s);
      g.beginPath(); [[0, -10], [2, -4], [10, 2], [10, 4], [2, 2], [1.5, 7], [4, 9], [4, 10], [0, 9], [-4, 10], [-4, 9], [-1.5, 7], [-2, 2], [-10, 4], [-10, 2], [-2, -4]].forEach(([a, b], i) => g[i ? 'lineTo' : 'moveTo'](a, b)); g.closePath();
      g.fillStyle = p.emergency ? stop : mine ? you : p.ground ? dim : ink; g.fill(); if (on || mine) { g.lineWidth = 1.5; g.strokeStyle = mine ? '#17191a' : you; g.stroke(); } g.restore();
      if (mine || on) label(p.callsign, x + 8, y, ink, '800 15px Overpass, sans-serif', true);
    }
    for (const [icao, a] of Object.entries(AIRPORTS)) {
      if (a.x === null) continue; const x = this.X(a.x), y = this.Y(a.y), end = this.route[0] === icao || this.route.at(-1) === icao, up = this.staffed.has(icao);
      g.fillStyle = end ? you : up ? go : dim; g.fillRect(x - 5, y - 5, 10, 10);
      label(w < 520 && !end ? icao : a.name, x, y, end || up ? ink : dim, `${end || up ? 700 : 400} 14px Overpass, sans-serif`, end);
    }
    for (const p of this.planes) if (p.callsign !== this.mine && p.callsign !== this.picked) { const x = this.X(p.x), y = this.Y(p.y); if (x > 0 && y > 0 && x < w && y < h) label(p.callsign, x + 5, y, ink, '400 13px Overpass, sans-serif'); }
    if (this.view.k > 0.02) for (const [n, fx, fy] of FIXES) { const x = this.X(fx), y = this.Y(fy); if (x < 0 || y < 0 || x > w || y > h || this.route.includes(n)) continue; g.strokeStyle = dim; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y - 4); g.lineTo(x + 4, y + 3); g.lineTo(x - 4, y + 3); g.closePath(); g.stroke(); label(n, x, y, dim, '400 13px Overpass, sans-serif'); }
  }
}
