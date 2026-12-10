// The only file you need to edit. Both values are safe to be public.
export const CONFIG = {
  // Discord Developer Portal > your application > OAuth2 > Client ID.
  // Never put a client SECRET in this file. The site does not need one.
  discordClientId: '1580373890750881844',

  // Address of your relay (worker/worker.js), for example
  // 'https://atc24-relay.yourname.workers.dev'. Optional: it adds the Live map tab
  // and who is on duty. FlightEye works without it.
  // When you run "node server.mjs" on your own computer it is set for you.
  liveDataUrl: '',
};
export const IS_LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
export const LIVE_URL = (CONFIG.liveDataUrl || (IS_LOCAL ? '/api' : '')).replace(/\/$/, '');
