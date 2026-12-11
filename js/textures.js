// Prozedurale Texturen (Canvas) – keine externen Bilddateien nötig
import * as THREE from 'three';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

// periodische Value-Noise (kachelbar)
function periodicNoise(size, cells, seed) {
  let s = seed >>> 0; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const g = []; for (let i = 0; i < cells * cells; i++) g.push(rnd());
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = x / size * cells, fy = y / size * cells;
    const ix = Math.floor(fx), iy = Math.floor(fy), ax = fx - ix, ay = fy - iy;
    const sx = ax * ax * (3 - 2 * ax), sy = ay * ay * (3 - 2 * ay);
    const G = (a, b) => g[((b % cells) * cells) + (a % cells)];
    out[y * size + x] = (G(ix, iy) * (1 - sx) + G(ix + 1, iy) * sx) * (1 - sy) + (G(ix, iy + 1) * (1 - sx) + G(ix + 1, iy + 1) * sx) * sy;
  }
  return out;
}

function toTexture(c, repeat = true, aniso = 8) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// Gelände-Schnee: weiche Wellen + Glitzer
export function snowTexture() {
  const S = 256, c = canvas(S, S), ctx = c.getContext('2d'), img = ctx.createImageData(S, S);
  const n1 = periodicNoise(S, 8, 3), n2 = periodicNoise(S, 32, 7), n3 = periodicNoise(S, 64, 11);
  let s = 99; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < S * S; i++) {
    let v = 0.86 + n1[i] * 0.08 + n2[i] * 0.05 + n3[i] * 0.03;
    if (rnd() < 0.004) v = 1.08;
    const b = Math.min(255, v * 238);
    img.data[i * 4] = b * 0.97; img.data[i * 4 + 1] = b * 0.985; img.data[i * 4 + 2] = Math.min(255, b * 1.02); img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c);
}

// Präparierte Rennpiste: Kordsamt-Rillen in Fahrtrichtung, Spuren, Eisplatten
export function pisteTexture() {
  const S = 512, c = canvas(S, S), ctx = c.getContext('2d'), img = ctx.createImageData(S, S);
  const n1 = periodicNoise(S, 6, 21), n2 = periodicNoise(S, 24, 5), n3 = periodicNoise(S, 96, 17);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const cord = 0.5 + 0.5 * Math.sin(x / S * Math.PI * 2 * 48);        // Rillen (in u-Richtung)
    let v = 0.9 + cord * 0.035 + n2[i] * 0.04 + n3[i] * 0.025;
    const ice = Math.max(0, n1[i] - 0.62) * 0.9;                       // glatte, eisige Stellen
    v = v * (1 - ice * 0.25);
    const r = 238 * v, g = 242 * v, b = 252 * Math.min(1.05, v + ice * 0.15);
    img.data[i * 4] = Math.min(255, r); img.data[i * 4 + 1] = Math.min(255, g); img.data[i * 4 + 2] = Math.min(255, b); img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // Fahrspuren der Vorläufer
  ctx.globalAlpha = 0.06; ctx.strokeStyle = '#4a5a78'; ctx.lineWidth = 2;
  for (let k = 0; k < 9; k++) {
    const x0 = 40 + k * 52 + (k % 3) * 7;
    ctx.beginPath(); ctx.moveTo(x0, 0); for (let y = 0; y <= S; y += 16) ctx.lineTo(x0 + Math.sin(y / S * Math.PI * 2 + k) * 10, y); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return toTexture(c, true, 16);
}

// A-Netz (Fangnetz): orange Maschen mit transparenten Löchern
export function netTexture() {
  const W = 256, H = 256, c = canvas(W, H), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(255,92,24,0.95)'; ctx.lineWidth = 3;
  const m = 16;
  for (let i = -H; i < W + H; i += m) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + H, H); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i, H); ctx.lineTo(i + H, 0); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(230,60,20,1)';
  ctx.fillRect(0, 0, W, 14); ctx.fillRect(0, H - 10, W, 10);
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// Werbe-/Streckenbanner
export function bannerTexture(text, bg = '#d81e2c', fg = '#ffffff', w = 1024, h = 160, font = '900 104px Arial, Helvetica, sans-serif') {
  const c = canvas(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = fg; ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 4);
  return toTexture(c, false, 8);
}

// Felsen
export function rockTexture() {
  const S = 256, c = canvas(S, S), ctx = c.getContext('2d'), img = ctx.createImageData(S, S);
  const n1 = periodicNoise(S, 8, 31), n2 = periodicNoise(S, 32, 37);
  for (let i = 0; i < S * S; i++) {
    const v = 0.45 + n1[i] * 0.3 + n2[i] * 0.2;
    img.data[i * 4] = 120 * v + 30; img.data[i * 4 + 1] = 116 * v + 30; img.data[i * 4 + 2] = 112 * v + 32; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c);
}

// Holz (Starthaus, Chalets)
export function woodTexture() {
  const W = 128, H = 128, c = canvas(W, H), ctx = c.getContext('2d');
  ctx.fillStyle = '#7a4a26'; ctx.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 16) { ctx.fillStyle = y % 32 ? '#6b3f20' : '#83522c'; ctx.fillRect(0, y, W, 14); ctx.fillStyle = '#4a2a14'; ctx.fillRect(0, y + 14, W, 2); }
  return toTexture(c);
}

// Rundes weiches Partikel
export function particleTexture() {
  const S = 64, c = canvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Anzeigetafel im Ziel
export function scoreboardTexture(lines) {
  const c = canvas(512, 256), ctx = c.getContext('2d');
  ctx.fillStyle = '#0b1220'; ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#2a3a5a'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, 504, 248);
  ctx.fillStyle = '#ffd24a'; ctx.font = '900 64px Arial'; ctx.textAlign = 'center'; ctx.fillText(lines[0], 256, 100);
  ctx.fillStyle = '#ffffff'; ctx.font = '700 44px Arial'; ctx.fillText(lines[1] || '', 256, 180);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
