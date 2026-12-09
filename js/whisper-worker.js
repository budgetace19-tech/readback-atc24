// Speech to text, on this computer. The model is downloaded once and cached by the browser.
import { pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.1';
let run = null;
const files = {};
const progress = (p) => {
  if (p.status !== 'progress' || !p.total) return;
  files[p.file] = [p.loaded, p.total];
  const [a, b] = Object.values(files).reduce((s, f) => [s[0] + f[0], s[1] + f[1]], [0, 0]);
  postMessage({ type: 'progress', loaded: a, total: b });
};
async function load(model) {
  const id = `onnx-community/whisper-${model}.en`;
  let gpu = false;
  try { gpu = !!(await navigator.gpu?.requestAdapter()); } catch { /* no GPU */ }
  if (gpu) {
    try {
      run = await pipeline('automatic-speech-recognition', id, { device: 'webgpu', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' }, progress_callback: progress });
      await run(new Float32Array(16000));
      return 'graphics card';
    } catch (e) { console.warn('GPU speech failed, using the processor', e); }
  }
  run = await pipeline('automatic-speech-recognition', id, { device: 'wasm', dtype: 'q8', progress_callback: progress });
  return 'processor';
}
let queue = Promise.resolve();
onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      if (data.type === 'load') postMessage({ type: 'ready', device: await load(data.model) });
      else {
        const t = performance.now();
        const { text } = await run(data.audio);
        postMessage({ type: 'text', id: data.id, text: text.trim(), took: performance.now() - t });
      }
    } catch (e) { postMessage({ type: 'error', id: data.id, message: String(e?.message || e) }); }
  });
};
