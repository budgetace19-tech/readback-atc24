// The Readback desktop app. It shows the Readback website in its own window and adds what a website cannot do:
// read ATC24's live data, hear the computer's sound without sharing a tab, and show pop-ups over the game.
import { app, BrowserWindow, Menu, ipcMain, screen, session, shell } from 'electron';
import { fileURLToPath } from 'node:url';
import { relay } from './relay.mjs';

const HOME = (!app.isPackaged && process.env.READBACK_URL) || 'https://budgetace19-tech.github.io/readback-atc24/';
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const url = (u) => { try { return new URL(u); } catch { return null; } };
const isHome = (u) => { const a = url(u), b = new URL(HOME); return !!a && a.origin === b.origin && a.pathname.startsWith(b.pathname); };
const isDiscord = (u) => { const a = url(u); return !!a && a.protocol === 'https:' && a.hostname === 'discord.com'; };
const isFlightEye = (u) => { const a = url(u); return !!a && a.protocol === 'https:' && a.hostname === 'flighteye.org'; };
const outside = (u) => { if (url(u)?.protocol === 'https:') shell.openExternal(u); };
let win = null, popWin = null, hide = 0;

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win?.isMinimized()) win.restore(); win?.show(); win?.focus(); });

/* ---------- windows ---------- */
function open() {
  win = new BrowserWindow({ width: 1240, height: 860, minWidth: 420, minHeight: 500, title: 'Readback', backgroundColor: '#17191a',
    webPreferences: { preload: here('preload.cjs'), sandbox: true, contextIsolation: true, additionalArguments: [`--readback-home=${HOME}`], backgroundThrottling: false } }); // keeps working while the game is in front
  win.loadURL(HOME);
  win.webContents.on('will-navigate', (e, to) => { if (!isHome(to) && !isDiscord(to)) { e.preventDefault(); outside(to); } });
  win.webContents.setWindowOpenHandler(({ url: to }) => {
    if (isFlightEye(to)) return { action: 'allow', overrideBrowserWindowOptions: { width: 1100, height: 800, title: 'FlightEye', webPreferences: { preload: undefined, sandbox: true, contextIsolation: true } } };
    outside(to); return { action: 'deny' };
  });
  win.webContents.on('did-create-window', (w) => {
    w.webContents.on('will-navigate', (e, to) => { if (!isFlightEye(to)) { e.preventDefault(); outside(to); } });
    w.webContents.setWindowOpenHandler(({ url: to }) => { outside(to); return { action: 'deny' }; });
  });
  win.webContents.on('did-fail-load', (_, code, why, at, main) => {
    if (!main || code === -3) return;
    win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<meta name="color-scheme" content="dark"><body style="font:18px Arial;background:#17191a;color:#f3f4f2;display:grid;place-content:center;height:90vh;text-align:center"><h1>Readback could not load</h1><p>Check your internet. I will try again in a few seconds.</p>`)}`);
    setTimeout(() => win?.loadURL(HOME), 8000);
  });
  win.on('closed', () => { win = null; popWin?.destroy(); app.quit(); });
}

/** A small card in the corner that stays above the game and never takes the keyboard from it. */
async function pop(note) {
  if (!popWin || popWin.isDestroyed()) {
    popWin = new BrowserWindow({ width: 460, height: 120, show: false, frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true,
      ...(process.platform === 'darwin' ? { type: 'panel' } : {}), webPreferences: { preload: here('pop-preload.cjs'), sandbox: true, contextIsolation: true } });
    popWin.setAlwaysOnTop(true, 'screen-saver');
    popWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    popWin.webContents.on('will-navigate', (e) => e.preventDefault());
    await popWin.loadFile(here('pop.html'));
  }
  popWin.webContents.send('note', note);
}
ipcMain.on('pop-size', (e, height) => {
  if (e.sender !== popWin?.webContents) return;
  const { workArea: a } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), h = Math.min(Math.max(60, Math.round(Number(height) || 0)), a.height - 40);
  popWin.setBounds({ x: a.x + a.width - 460 - 16, y: a.y + 16, width: 460, height: h }); popWin.showInactive();
  clearTimeout(hide); hide = setTimeout(() => popWin?.isDestroyed() || popWin.hide(), 20000);
});
ipcMain.on('pop-close', (e) => { if (e.sender === popWin?.webContents) popWin.hide(); });

/* ---------- what the page may ask for ---------- */
const trusted = (e) => e.sender === win?.webContents && e.senderFrame === win.webContents.mainFrame && isHome(e.senderFrame.url);
const text = (v, max) => String(v ?? '').slice(0, max);
ipcMain.handle('live', (e, name) => (trusted(e) ? relay(String(name)) : { status: 403, body: '{}' }));
ipcMain.on('pop', (e, n) => { if (trusted(e)) pop({ title: text(n?.title, 120), todo: text(n?.todo, 400), say: text(n?.say, 400) }); });

/* ---------- flight plans filed in Discord ---------- */
function plans(wait = 5000) {
  let ws; try { ws = new WebSocket('wss://24data.ptfs.app/wss'); } catch { return; }
  ws.onmessage = ({ data }) => {
    try { const m = JSON.parse(data); wait = 5000; if (m.t === 'FLIGHT_PLAN' && win && isHome(win.webContents.getURL())) win.webContents.send('plan', m.d); } catch { /* not for us */ }
  };
  ws.onerror = () => {};
  ws.onclose = () => setTimeout(() => plans(Math.min(wait * 2, 300000)), wait);
}

app.whenReady().then(() => {
  const s = session.defaultSession, ok = new Set(['media', 'display-capture', 'clipboard-sanitized-write']);
  s.setPermissionRequestHandler((wc, what, done, d) => done(ok.has(what) && isHome(d.requestingUrl || wc.getURL())));
  s.setPermissionCheckHandler((wc, what, origin) => ok.has(what) && url(origin)?.origin === new URL(HOME).origin);
  // "Start listening": hand over the computer's sound. A picture has to come with it, so it gets Readback's own window.
  // That way the app never records the screen, and macOS only asks about sound.
  s.setDisplayMediaRequestHandler((req, done) => { try { done(req.frame && isHome(req.frame.url) ? { video: req.frame, audio: 'loopback' } : {}); } catch { /* the page is told it was refused */ } });
  Menu.setApplicationMenu(Menu.buildFromTemplate([...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []), { role: 'editMenu' }, { label: 'View', submenu: [{ role: 'reload' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'togglefullscreen' }] }, { role: 'windowMenu' }]));
  open(); plans();
});
app.on('window-all-closed', () => app.quit());
