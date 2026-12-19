// Branje črtne kode s kamero. Kjer brskalnik pozna BarcodeDetector, bere on;
// drugje (iPhone) knjižnica zxing-wasm iz js/vendor/zxing (MIT), ki se naloži šele tu.
import { normalizeBarcode } from './off.js';

const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
const EVERY_MS = 120;
const MAX_WIDTH = 1280;

async function nativeReader() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const have = await window.BarcodeDetector.getSupportedFormats();
    if (!have.includes('ean_13')) return null;
    const det = new window.BarcodeDetector({ formats: NATIVE_FORMATS.filter((f) => have.includes(f)) });
    return async (canvas) => (await det.detect(canvas)).map((r) => normalizeBarcode(r.rawValue, { upcE: r.format === 'upc_e' }));
  } catch { return null; }
}

async function wasmReader() {
  const zx = await import('./vendor/zxing/reader/index.js');
  const wasm = new URL('./vendor/zxing/zxing_reader.wasm', import.meta.url).href;
  // Brez tega bi knjižnica jedro prenesla s tujega strežnika.
  await zx.prepareZXingModule({
    overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasm : prefix + path) },
    fireImmediately: true,
  });
  return async (canvas, g) => {
    const found = await zx.readBarcodes(g.getImageData(0, 0, canvas.width, canvas.height), {
      formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: true, maxNumberOfSymbols: 1,
    });
    return found.map((r) => normalizeBarcode(r.text, { upcE: r.format === 'UPCE' }));
  };
}

/** Ali brskalnik sploh da kamero (rabi https ali localhost). */
export function cameraSupported() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}

/**
 * Zažene kamero v danem <video>. onCode(koda) se pokliče enkrat, nato se kamera ugasne.
 * onState('live' | 'denied' | 'nocamera' | 'failed'). Vrne { stop }.
 */
export function startScanner(video, { onCode, onState }) {
  let stopped = false, stream = null, timer = null, last = null;

  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    if (stream) for (const t of stream.getTracks()) t.stop();
    stream = null;
    video.srcObject = null;
  };

  (async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      // Okno se je med vprašanjem za dovoljenje lahko že zaprlo.
      if (stopped) { for (const t of s.getTracks()) t.stop(); return; }
      stream = s;
      video.srcObject = s;
      await video.play();
    } catch (e) {
      if (stopped) return;
      stop();
      const name = e && e.name;
      onState(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied'
        : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'nocamera' : 'failed');
      return;
    }

    let read, native;
    try {
      read = await nativeReader();
      native = !!read;
      if (!read) read = await wasmReader();
    } catch { if (!stopped) { stop(); onState('failed'); } return; }
    if (stopped) return;
    onState('live');

    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d', { willReadFrequently: true });
    let errors = 0;
    const tick = async () => {
      if (stopped) return;
      try {
        if (video.videoWidth) {
          const k = Math.min(1, MAX_WIDTH / video.videoWidth);
          canvas.width = Math.round(video.videoWidth * k);
          canvas.height = Math.round(video.videoHeight * k);
          g.drawImage(video, 0, 0, canvas.width, canvas.height);
          const code = (await read(canvas, g)).find(Boolean) || null;
          if (stopped) return;
          // Dvakrat zapored ista koda, da se napačno prebrana ne prikrade.
          if (code && code === last) { stop(); onCode(code); return; }
          if (code) last = code;
        }
        errors = 0;
      } catch {
        if (stopped) return;
        if (++errors >= 5) {
          if (!native) { stop(); onState('failed'); return; }
          // BarcodeDetector obstaja, a ne dela: preklopi na knjižnico.
          try { read = await wasmReader(); native = false; errors = 0; } catch { if (!stopped) { stop(); onState('failed'); } return; }
        }
      }
      if (!stopped) timer = setTimeout(tick, EVERY_MS);
    };
    tick();
  })();

  return { stop };
}
