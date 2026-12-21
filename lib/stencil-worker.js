/* InkForge stencil processing. Runs off the main thread so sliders stay smooth.
   In:  { id, w, h, rgba (Uint8ClampedArray), p: params }
   Out: { id, mask (Uint8Array, 1 = ink), line ({ lens, pts }: the ink's outlines, smoothed) or null }
   Modes: 'lines' (difference-of-Gaussians edges), 'solid' (threshold), 'sketch' (lines + dark fills). */

function gray(rgba, w, h, contrast, bright) {
  const g = new Float32Array(w * h);
  const c = (100 + contrast) / 100;            // contrast -50..50 -> 0.5..1.5
  for (let i = 0, j = 0; i < g.length; i++, j += 4) {
    const a = rgba[j + 3] / 255;               // transparent areas count as white
    let v = (0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]) * a + 255 * (1 - a);
    v = (v - 128) * c + 128 + bright;
    g[i] = v < 0 ? 0 : v > 255 ? 255 : v;
  }
  return g;
}

// Separable Gaussian blur.
function blur(src, w, h, sigma) {
  const r = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(r * 2 + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let s = 0;
      if (x >= r && x < w - r) { for (let i = -r, o = row + x; i <= r; i++) s += src[o + i] * k[i + r]; }
      else for (let i = -r; i <= r; i++) { const xx = x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i; s += src[row + xx] * k[i + r]; }
      tmp[row + x] = s;
    }
  }
  // Vertical pass row by row (accumulating whole rows) so memory is read in order.
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let i = -r; i <= r; i++) {
      const yy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i, src = yy * w, kv = k[i + r];
      for (let x = 0; x < w; x++) out[row + x] += tmp[src + x] * kv;
    }
  }
  return out;
}

function dilate(m, w, h) {
  const o = new Uint8Array(m);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!m[i] && (m[i - 1] || m[i + 1] || m[i - w] || m[i + w])) o[i] = 1;
  }
  return o;
}

// Removes ink pixels with too few inked neighbours (specks, noise). Repeated `passes` times.
function clean(m, w, h, passes) {
  for (let p = 0; p < passes; p++) {
    const o = new Uint8Array(m);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!m[i]) continue;
      const n = m[i - w - 1] + m[i - w] + m[i - w + 1] + m[i - 1] + m[i + 1] + m[i + w - 1] + m[i + w] + m[i + w + 1];
      if (n < 2) o[i] = 0;
    }
    m = o;
  }
  return m;
}

/* The outlines of the ink, walked along the pixel edges with the ink on the right: [Float32Array of x, y per loop].
   Ink touching only at a corner counts as joined, so thin slanted lines stay whole. */
function trace(m, w, h) {
  const W = w + 1, out = new Uint8Array(W * (h + 1)), loops = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!m[i]) continue;
    const v = y * W + x;
    if (!y || !m[i - w]) out[v] |= 1;                       // top edge, going right
    if (x === w - 1 || !m[i + 1]) out[v + 1] |= 2;          // right edge, going down
    if (y === h - 1 || !m[i + w]) out[v + W + 1] |= 4;      // bottom edge, going left
    if (!x || !m[i - 1]) out[v + W] |= 8;                   // left edge, going up
  }
  const step = [1, W, -1, -W];
  for (let s = 0; s < out.length; s++) while (out[s]) {
    let v = s, d = out[s] & 1 ? 0 : out[s] & 2 ? 1 : out[s] & 4 ? 2 : 3; const p = [];
    for (;;) {
      p.push(v % W, (v / W) | 0); out[v] &= ~(1 << d); v += step[d];
      const b = out[v], l = (d + 3) & 3, r = (d + 1) & 3;
      if (b & (1 << l)) d = l; else if (b & (1 << d)); else if (b & (1 << r)) d = r; else break;
    }
    loops.push(p);
  }
  return loops;
}

/* Rounds a closed outline along its length. Done twice over (what the first pass took off is smoothed and put back),
   so curves and dots keep their size and only the steps and wobbles go. */
function smoothLoop(p, sigma) {
  const n = p.length / 2, s = Math.min(sigma, n / 12), r = Math.ceil(s * 2.5);
  if (r < 1 || s < 0.3) return Float32Array.from(p);
  const k = new Float32Array(r + 1); let sum = 0;
  for (let i = 0; i <= r; i++) { k[i] = Math.exp(-(i * i) / (2 * s * s)); sum += i ? 2 * k[i] : k[i]; }
  for (let i = 0; i <= r; i++) k[i] /= sum;
  const pass = (a) => { const o = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { let x = a[i * 2] * k[0], y = a[i * 2 + 1] * k[0];
      for (let j = 1; j <= r; j++) { const u = ((i + j) % n) * 2, v = ((i - j + n * 2) % n) * 2; x += (a[u] + a[v]) * k[j]; y += (a[u + 1] + a[v + 1]) * k[j]; }
      o[i * 2] = x; o[i * 2 + 1] = y; }
    return o; };
  const g = pass(p), rest = new Float32Array(n * 2);
  for (let i = 0; i < rest.length; i++) rest[i] = p[i] - g[i];
  const back = pass(rest);
  for (let i = 0; i < g.length; i++) g[i] += back[i];
  const every = Math.min(3, Math.max(1, Math.floor(s / 1.5))); if (every < 2) return g;
  const o = new Float32Array(Math.ceil(n / every) * 2);
  for (let i = 0, j = 0; i < n; i += every) { o[j++] = g[i * 2]; o[j++] = g[i * 2 + 1]; }
  return o;
}

/* Biggest first, so each loop is drawn over the one it sits in: ink, the holes in it, ink inside those. A hole's
   length is negative. */
function outline(m, w, h, sigma, minArea) {
  const A = [];
  for (const p of trace(m, w, h)) {
    let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
    if (Math.abs(a) / 2 >= minArea) A.push([a, smoothLoop(p, sigma)]);
  }
  A.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0])); const L = A.map(a => a[1]);
  const lens = new Int32Array(L.length), pts = new Float32Array(L.reduce((a, p) => a + p.length, 0)); let o = 0;
  L.forEach((p, i) => { lens[i] = p.length / 2 * (A[i][0] < 0 ? -1 : 1); pts.set(p, o); o += p.length; });
  return { lens, pts };
}

self.onmessage = (e) => {
  const { id, w, h, rgba, p } = e.data, k = e.data.k || 1, q = p.quality || 1, smooth = p.smooth || 0, fine = q > 1;
  // k: how many times bigger than the basic working size the picture came in, so every size below grows with it
  const g = gray(rgba, w, h, p.contrast, p.bright);
  let mask = new Uint8Array(w * h);
  if (p.mode !== 'solid') {
    // Detail 1..10: higher = finer lines (smaller blur). Sensitivity from line amount 0..100.
    const s = (0.6 + (10 - p.detail) * 0.22) * k;
    const g1 = blur(g, w, h, s), g2 = blur(g, w, h, s * 1.6);
    const t = 1 + (100 - p.amount) * 0.12;     // lower t -> more edges picked up
    for (let i = 0; i < mask.length; i++) if (g1[i] - g2[i] < -t) mask[i] = 1;
    for (let n = Math.round(p.weight * k); n > 0; n--) mask = dilate(mask, w, h);
  }
  if (p.mode !== 'lines') {
    const th = p.mode === 'sketch' ? p.threshold * 0.55 : p.threshold;
    const src = p.mode === 'solid' || fine ? blur(g, w, h, Math.max(0.8, 0.35 * k) + (p.mode === 'sketch' ? smooth * 0.12 * k : 0)) : g;
    for (let i = 0; i < mask.length; i++) if (src[i] < th) mask[i] = 1;
  }
  if (p.clean) mask = clean(mask, w, h, p.clean);
  if (p.gap) {                                 // join gaps: grow, then shrink back by the same
    const n = Math.round(p.gap * k), flip = (m) => { const o = new Uint8Array(m.length); for (let i = 0; i < m.length; i++) o[i] = m[i] ? 0 : 1; return o; };
    for (let i = 0; i < n; i++) mask = dilate(mask, w, h);
    mask = flip(mask); for (let i = 0; i < n; i++) mask = dilate(mask, w, h); mask = flip(mask);
  }
  // the ink as smooth outlines, drawn at any size; at the lowest quality with no smoothing it stays plain pixels
  const line = fine || smooth ? outline(mask, w, h, (fine ? 0.9 : 0) + smooth * 0.55 * Math.sqrt(k), fine ? p.clean * p.clean * 4 * k * k : 0) : null;
  self.postMessage({ id, mask, line }, line ? [mask.buffer, line.lens.buffer, line.pts.buffer] : [mask.buffer]);
};
