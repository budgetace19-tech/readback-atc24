// Captures the shared Discord tab, cuts it into radio calls, and gets each one transcribed.
// Audio stays in memory on this computer and is dropped after it has been read.
const RATE = 16000;
const TAP = `registerProcessor('tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(1600); this.n = 0; }
  process([input]) {
    const c = input[0]; if (!c) return true;
    for (let i = 0; i < c.length; i++) {
      let v = 0; for (const ch of input) v += ch[i]; this.b[this.n++] = v / input.length;
      if (this.n === 1600) { this.port.postMessage(this.b, [this.b.buffer]); this.b = new Float32Array(1600); this.n = 0; }
    }
    return true;
  } });`;

/** Splits 100 ms chunks into separate transmissions. */
export class Splitter {
  constructor(onCall) { this.onCall = onCall; this.silence = 0.9; this.minLevel = 0; this.noise = 0.004; this.reset(); this.before = []; }
  reset() { this.parts = []; this.quiet = 0; this.gaps = []; this.loud = []; this.on = false; }
  push(chunk) {
    const level = Math.sqrt(chunk.reduce((s, v) => s + v * v, 0) / chunk.length);
    const limit = Math.min(0.05, Math.max(0.004, this.noise * 3, this.minLevel));
    const voice = level > limit;
    if (!voice) this.noise = this.noise * 0.95 + level * 0.05;
    if (!this.on) {
      this.before = [...this.before, chunk].slice(-4);
      if (voice) { this.on = true; this.parts = this.before; this.before = []; this.loud = [level]; }
      return level;
    }
    this.parts.push(chunk);
    if (voice) { if (this.quiet >= 0.3) this.gaps.push(this.quiet); this.quiet = 0; this.loud.push(level); } else this.quiet += 0.1;
    if (this.quiet >= this.silence || this.parts.length >= 270) this.end();
    return level;
  }
  end() {
    const { parts, loud, gaps } = this;
    this.reset();
    if (loud.length < 4) return; // a click, not a voice
    const audio = new Float32Array(parts.length * 1600);
    parts.forEach((p, i) => audio.set(p, i * 1600));
    this.onCall({ audio, seconds: loud.length / 10, pause: Math.max(0, ...gaps), level: loud.reduce((a, b) => a + b, 0) / loud.length });
  }
}

export class Listener {
  /** on: {text, level, progress, ready, ended, error, busy} */
  constructor(on) { this.on = on; this.jobs = new Map(); this.next = 1; this.splitter = new Splitter((c) => this.transcribe(c)); }

  loadModel(model) {
    if (this.model === model) return this.loading;
    this.worker?.terminate(); this.jobs.clear(); this.model = model;
    this.worker = new Worker(new URL(`./whisper-worker.js${new URL(import.meta.url).search}`, import.meta.url), { type: 'module' });
    this.loading = new Promise((done, fail) => {
      const broke = (message) => { this.model = null; fail(new Error(message)); };
      this.worker.onerror = () => broke('The speech model could not start. Check your internet connection and try again.');
      this.worker.onmessage = ({ data }) => {
        if (data.type === 'progress') this.on.progress(data.loaded, data.total);
        else if (data.type === 'ready') { this.on.ready(data.device); done(); }
        else if (data.type === 'error' && !data.id) broke(`The speech model could not load (${data.message}).`);
        else {
          const job = this.jobs.get(data.id); this.jobs.delete(data.id); this.on.busy(this.jobs.size);
          const text = (data.text || '').replace(/\[[^\]]*\]|\([^)]*\)|♪/g, '').trim();
          if (data.type === 'error') this.on.error('One call could not be read. Ask ATC to say again if it was for you.');
          else if (/[a-z0-9]{2}/i.test(text) && !/^(you|thank you|thanks for watching|bye)[.! ]*$/i.test(text)) this.on.text(text, job, data.took);
        }
      };
      this.worker.postMessage({ type: 'load', model });
    });
    return this.loading;
  }
  transcribe({ audio, ...info }) {
    const id = this.next++;
    this.jobs.set(id, info); this.on.busy(this.jobs.size);
    this.worker.postMessage({ type: 'audio', id, audio }, [audio.buffer]);
  }
  async open(node) {
    const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
    await this.ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url);
    const tap = new AudioWorkletNode(this.ctx, 'tap', { numberOfOutputs: 1 });
    tap.port.onmessage = ({ data }) => this.on.level(this.splitter.push(data));
    node.connect(tap); tap.connect(this.ctx.destination); // the tap outputs silence
  }
  /** Must be called straight from a click: the browser asks which tab to share. */
  async startTab() {
    if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('This browser cannot share tab sound. Open this site in Chrome or Edge on a computer.');
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: globalThis.readbackApp ? { frameRate: 1 } : true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false }, systemAudio: 'include' });
    } catch { throw new Error(globalThis.readbackApp ? 'I am not allowed to hear this computer yet. On a Mac open System Settings, Privacy & Security, Screen & System Audio Recording, turn on Readback under System Audio Recording Only, then open Readback again.' : 'Nothing was shared. Press Start listening and pick your Discord tab.'); }
    if (!stream.getAudioTracks().length) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('That share had no sound. Try again, pick the Discord tab and turn on "Also share tab audio".');
    }
    this.stream = stream;
    stream.getAudioTracks()[0].addEventListener('ended', () => { if (this.stream === stream) { this.stop(); this.on.ended(); } });
    this.ctx = new AudioContext({ sampleRate: RATE });
    await this.ctx.resume();
    await this.open(this.ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())));
  }
  /** Reads a recording instead of a live tab. */
  async readFile(file) {
    const ctx = new OfflineAudioContext(1, RATE, RATE);
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    const data = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) buf.getChannelData(c).forEach((v, i) => { data[i] += v / buf.numberOfChannels; });
    const s = new Splitter((c) => this.transcribe({ ...c, file: true })); s.silence = this.splitter.silence;
    for (let i = 0; i + 1600 <= data.length; i += 1600) s.push(data.slice(i, i + 1600));
    s.end();
  }
  stop() {
    this.splitter.end?.();
    this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null;
    this.ctx?.close(); this.ctx = null;
  }
}
