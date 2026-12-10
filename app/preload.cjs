// Gives the Readback page three things and nothing else. Discord's sign-in page gets none of them.
const { contextBridge, ipcRenderer } = require('electron');
const home = process.argv.find((a) => a.startsWith('--readback-home='))?.slice(16);
if (home && location.origin === new URL(home).origin && location.pathname.startsWith(new URL(home).pathname)) {
  contextBridge.exposeInMainWorld('readbackApp', {
    live: (name) => ipcRenderer.invoke('live', name),
    pop: (note) => ipcRenderer.send('pop', note),
    onPlan: (f) => { ipcRenderer.on('plan', (_, d) => f(d)); },
  });
}
