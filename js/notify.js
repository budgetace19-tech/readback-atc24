// Pop-ups that say what to do and what to say. In the desktop app they float over the game.
// On the website they are normal browser notifications.
import { app } from './live.js';
const KEY = 'rb.pop';
const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const granted = () => typeof Notification !== 'undefined' && Notification.permission === 'granted';
export const popsOn = () => (app ? read() !== 'off' : read() === 'on' && granted());
/** Returns '' when it worked, or a sentence saying why not. Call it from a click. */
export async function setPops(on) {
  if (on && !app) {
    if (typeof Notification === 'undefined') return 'This browser cannot show notifications.';
    if (!granted() && (await Notification.requestPermission()) !== 'granted') return 'Notifications are blocked. Allow them for this site in your browser settings, then try again.';
  }
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private window */ }
  return '';
}
let queue = [], busy = 0;
/** { title, todo, say } ; "after" waits a few seconds, so an answer to ATC is never covered by the next thing. */
export function pop(note, after = 0) {
  if (!popsOn()) return;
  clearTimeout(busy); queue = after ? [...queue, note] : [];
  if (!after) show(note);
  else busy = setTimeout(() => { const last = queue.at(-1); queue = []; show(last); }, after);
}
function show({ title, todo = '', say = '' }) {
  if (app) { app.pop({ title, todo, say }); return; }
  try { const n = new Notification(say ? `Say: ${say}` : title, { body: [say ? title : '', todo].filter(Boolean).join('. '), tag: 'readback', renotify: true, silent: true, icon: 'icon.svg' }); n.onclick = () => { window.focus(); n.close(); }; } catch { /* not allowed here */ }
}
