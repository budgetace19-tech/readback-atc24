// Discord sign-in for a site with no server: authorization code + PKCE.
// Only the "identify" permission is asked for. The access token is used once to
// read the name and picture, then thrown away.
import { CONFIG } from '../config.js';

const API = 'https://discord.com/api/v10';
const KEEP = 'rb.user', WAIT = 'rb.signin', DAYS = 7;
const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
export const returnUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');

export function currentUser() {
  try {
    const u = JSON.parse(localStorage.getItem(KEEP));
    return u && u.until > Date.now() ? u : null;
  } catch { return null; }
}
export const signOut = () => localStorage.removeItem(KEEP);

export async function signIn() {
  const verifier = random(), state = random();
  sessionStorage.setItem(WAIT, JSON.stringify({ verifier, state }));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const q = new URLSearchParams({ client_id: CONFIG.discordClientId, response_type: 'code', scope: 'identify', redirect_uri: returnUrl(),
    state, code_challenge: b64(new Uint8Array(hash)), code_challenge_method: 'S256' });
  location.assign(`https://discord.com/oauth2/authorize?${q}`);
}

/** Call on page load. Finishes a sign-in if Discord just sent the person back. */
export async function finishSignIn() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return currentUser();
  const wait = JSON.parse(sessionStorage.getItem(WAIT) || 'null');
  sessionStorage.removeItem(WAIT);
  history.replaceState(null, '', returnUrl());
  if (q.has('error')) throw new Error('Discord sign-in was cancelled. Press the button to try again.');
  if (!wait || wait.state !== q.get('state')) throw new Error('That sign-in link did not start here. Press the button to try again.');
  const res = await fetch(`${API}/oauth2/token`, { method: 'POST', body: new URLSearchParams({ client_id: CONFIG.discordClientId, grant_type: 'authorization_code',
    code: q.get('code'), redirect_uri: returnUrl(), code_verifier: wait.verifier }) });
  if (!res.ok) throw new Error('Discord did not accept the sign-in. Check the Client ID and the redirect address, then try again.');
  const { access_token: token } = await res.json();
  const me = await fetch(`${API}/users/@me`, { headers: { Authorization: `Bearer ${token}` } });
  if (!me.ok) throw new Error('Signed in, but Discord did not share your name. Try again.');
  const d = await me.json();
  const user = { id: d.id, name: d.global_name || d.username, until: Date.now() + DAYS * 864e5,
    picture: d.avatar ? `https://cdn.discordapp.com/avatars/${d.id}/${d.avatar}.png?size=64` : '' };
  localStorage.setItem(KEEP, JSON.stringify(user));
  return user;
}
