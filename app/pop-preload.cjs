const { ipcRenderer } = require('electron');
ipcRenderer.on('note', (_, n) => {
  for (const k of ['title', 'todo', 'say']) { document.getElementById(k).textContent = n[k]; document.getElementById(k).parentElement.hidden = !n[k]; }
  requestAnimationFrame(() => ipcRenderer.send('pop-size', document.getElementById('card').getBoundingClientRect().height + 8));
});
addEventListener('DOMContentLoaded', () => document.addEventListener('click', () => ipcRenderer.send('pop-close')));
