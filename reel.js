'use strict';
/* InkForge reel maker: quick, consistent vertical (9:16) tattoo reels.
   A reel = optional intro card + clips (photos/videos) + optional outro card, drawn on one canvas.
   The look (fonts, colours, handle, transitions) is a saved "style" so every reel matches.
   Reels are saved like designs (see "Saved reels" in app.js): clips are copied into the media folder. Export records the
   canvas + Web Audio mix in real time with MediaRecorder (MP4 where the browser supports it). */

const REEL_VERSION = 10;   // app.js checks this matches, to catch a stale cached copy
// Card backgrounds: { ref, op, zoom, rot, flip } with ref = media file name (kept in the media folder).
const REEL_CARD_BG = { ref: '', op: 0.55, zoom: 1, rot: 0, flip: false };
const REEL_STYLE_DEFAULTS = {
  title: '', handle: '', intro: true, outro: true, outroText: 'Book now',
  font: 'display', color: '#e9e3d6', accent: '#1fb5a8', transition: 'fade',
  transDir: 'left', transDur: 0.32,                 // wipe/slide come in from this side; seconds per transition
  captionPos: 'bottom', capSize: 'm', quality: '720',
  wmMode: 'text', wmPos: 'br', wmOp: 0.75,          // watermark: off | text (handle) | logo
  cardLogo: true, introBg: REEL_CARD_BG, outroBg: REEL_CARD_BG,
  introDur: 1.6, outroDur: 2.4,
  introPos: null, outroPos: null,                    // card text group moved on the preview: { x, y, s }
  logoRef: ''                                        // a logo for this style only (e.g. another artist); '' = studio logo
};
const reelLogoRef = (s) => s.logoRef || Settings.get('studio_logo_ref');
// Opposite / alternative versions of a transition, stored in its `dir`. Wipe and slide use sides.
const REEL_TR_VARIANTS = {
  zoom: [['in', 'Zoom in'], ['out', 'Zoom out']],
  fade: [['black', 'To black'], ['white', 'To white']],
  flash: [['white', 'White'], ['accent', 'Accent colour']],
  wipe: [['left', '← Left'], ['right', 'Right →'], ['top', '↑ Top'], ['bottom', '↓ Bottom']],
  slide: [['left', '← Left'], ['right', 'Right →'], ['top', '↑ Top'], ['bottom', '↓ Bottom']],
  whip: [['left', '← Left'], ['right', 'Right →']],
  doors: [['side', 'Sideways'], ['top', 'Up and down']],
  spin: [['right', 'Clockwise'], ['left', 'Anticlockwise']]
};
// A transition's variant, falling back to the type's first one when dir belongs to another type.
const trVariant = (tr) => { const v = REEL_TR_VARIANTS[tr.type]; return v ? (v.some(([k]) => k === tr.dir) ? tr.dir : v[0][0]) : ''; };
// Per-clip looks. ctx.filter strings; browsers without canvas filters just show the original.
const REEL_FILTERS = [
  ['none', 'Original', 'none'],
  ['fresh', 'Fresh ink', 'contrast(1.2) saturate(1.35) brightness(1.03)'],
  ['punch', 'Punchy', 'contrast(1.4) saturate(1.1)'],
  ['bw', 'B&W', 'grayscale(1) contrast(1.15)'],
  ['noir', 'Noir', 'grayscale(1) contrast(1.6) brightness(.9)'],
  ['warm', 'Warm', 'sepia(.25) saturate(1.2) hue-rotate(-8deg)'],
  ['cool', 'Cool', 'saturate(.9) hue-rotate(12deg) brightness(1.02)'],
  ['fade', 'Faded', 'contrast(.85) brightness(1.08) saturate(.8)'],
  ['vivid', 'Vivid', 'saturate(1.7) contrast(1.1)'],
  ['matte', 'Matte', 'contrast(.8) brightness(1.1) saturate(.9) sepia(.08)'],
  ['moody', 'Moody', 'contrast(1.25) brightness(.85) saturate(.75)'],
  ['golden', 'Golden hour', 'sepia(.35) saturate(1.4) brightness(1.05) hue-rotate(-12deg)'],
  ['teal', 'Teal & orange', 'contrast(1.15) saturate(1.3) hue-rotate(-6deg) sepia(.15)'],
  ['cine', 'Cinematic', 'contrast(1.3) saturate(.85) brightness(.92) sepia(.12)'],
  ['vintage', 'Vintage', 'sepia(.5) contrast(.9) brightness(1.05) saturate(.8)'],
  ['sepia', 'Sepia', 'sepia(.9) contrast(1.05)'],
  ['chrome', 'Chrome', 'contrast(1.35) saturate(1.25) brightness(1.05)'],
  ['dream', 'Dreamy', 'brightness(1.12) contrast(.85) saturate(1.15) blur(.6px)'],
  ['night', 'Night', 'brightness(.75) contrast(1.2) saturate(.7) hue-rotate(18deg)'],
  ['ink', 'Ink only', 'grayscale(1) contrast(2.2) brightness(1.15)'],
  ['pop', 'Pop art', 'saturate(2.4) contrast(1.4)'],
  ['frost', 'Frost', 'saturate(.6) hue-rotate(25deg) brightness(1.1)'],
  ['rose', 'Rose', 'sepia(.25) hue-rotate(-30deg) saturate(1.3)']
];
/* Per-clip adjustments (all 0 = untouched): [key, label, min, max]. Added on top of the clip's filter. */
const REEL_ADJ = [['bri', 'Brightness', -60, 60], ['con', 'Contrast', -60, 60], ['sat', 'Saturation', -100, 100], ['warm', 'Warmth', -60, 60],
  ['hue', 'Hue', -180, 180], ['soft', 'Soften', 0, 10]];
// The whole ctx.filter for a clip at frame width W: its look, then its adjustments.
function reelClipFilter(c, W = 1080) {
  const a = c.adj || {}, f = [REEL_FILTER_CSS[c.filter] || ''];
  if (a.bri) f.push(`brightness(${1 + a.bri / 100})`);
  if (a.con) f.push(`contrast(${1 + a.con / 100})`);
  if (a.sat) f.push(`saturate(${Math.max(0, 1 + a.sat / 100)})`);
  if (a.warm > 0) f.push(`sepia(${a.warm / 100})`); else if (a.warm < 0) f.push(`hue-rotate(${-a.warm * 0.4}deg) saturate(${1 + a.warm / 300})`);
  if (a.hue) f.push(`hue-rotate(${a.hue}deg)`);
  if (a.soft) f.push(`blur(${a.soft * W / 1080 * 0.6}px)`);
  const out = f.filter(x => x && x !== 'none').join(' ');
  return out || 'none';
}
/* Effects layered on a clip: [key, label, what it does]. Shake and Pulse move the picture; the rest draw over it. */
const REEL_FX = [['vignette', 'Vignette', 'Darkens the edges'], ['grain', 'Film grain', 'Moving film noise'], ['glitch', 'Glitch', 'Digital tears and colour split'],
  ['leak', 'Light leak', 'Warm light drifting across'], ['bars', 'Cinema bars', 'Black bars top and bottom'], ['scan', 'VHS lines', 'Old TV scanlines'],
  ['shake', 'Shake', 'Handheld camera shake'], ['pulse', 'Pulse', 'Beats in and out'], ['flicker', 'Flicker', 'Old film light flicker'],
  ['sparkle', 'Sparkle', 'Twinkling highlights'], ['frame', 'Border', 'An accent coloured frame'], ['blurin', 'Focus in', 'Starts blurred, sharpens']];
/* Timed effects (as in VN): each sits on part of a clip, from `at` for `len` seconds, played at `sp` speed and `amt`
   strength: { id, k, at, len, sp, amt } in clip.tfx. [key, label, group, what it does]. Moves change the picture's
   place before it is drawn ('pre'); the rest work on the drawn frame or lay something over it ('post'). */
const REEL_TFX = [
  ['shake', 'Shake', 'Move', 'Handheld camera shake'], ['quake', 'Earthquake', 'Move', 'A hard, fast shake'], ['heart', 'Heartbeat', 'Move', 'Thumps in and out like a heartbeat'],
  ['punch', 'Zoom punch', 'Move', 'Quick punches in on the beat'], ['zin', 'Zoom in', 'Move', 'Pushes in across the effect'], ['zout', 'Zoom out', 'Move', 'Pulls back across the effect'],
  ['wobble', 'Wobble', 'Move', 'A quick side to side tilt'], ['swing', 'Swing', 'Move', 'A slow pendulum swing'], ['bounce', 'Bounce', 'Move', 'Hops up and down'],
  ['spin', 'Spin', 'Move', 'One full turn'], ['drift', 'Drift', 'Move', 'A slow float across'],
  ['glitch', 'Glitch', 'Digital', 'Torn, shifted bands and colour flashes'], ['rgb', 'RGB split', 'Digital', 'Red and blue pull apart'], ['vhs', 'VHS', 'Digital', 'Tape lines, wobble and colour bleed'],
  ['pixel', 'Pixelate', 'Digital', 'Big blocky pixels'], ['tvoff', 'TV off', 'Digital', 'Squeezes to a line like an old TV switching off'],
  ['blur', 'Blur', 'Lens', 'Soft focus'], ['zblur', 'Zoom blur', 'Lens', 'Streaks out from the middle'], ['ghost', 'Double vision', 'Lens', 'A see-through copy drifting'], ['glow', 'Glow', 'Lens', 'A soft dreamy bloom'],
  ['mirror', 'Mirror', 'Lens', 'The left half mirrored'], ['kaleido', 'Kaleidoscope', 'Lens', 'Mirrored four ways'], ['split4', 'Four up', 'Lens', 'Four copies in a grid'],
  ['bw', 'Black & white', 'Colour', 'Drains the colour'], ['sepia', 'Sepia', 'Colour', 'Old photo brown'], ['invert', 'Invert', 'Colour', 'Negative colours'], ['hue', 'Colour cycle', 'Colour', 'Runs through the rainbow'],
  ['flash', 'Flash', 'Light', 'A white camera flash'], ['strobe', 'Strobe', 'Light', 'Fast flashing light'], ['fadeb', 'Fade to black', 'Light', 'Darkens to black'], ['fadew', 'Fade to white', 'Light', 'Brightens to white'],
  ['burn', 'Film burn', 'Light', 'Hot orange light burning in at the edges'], ['leak', 'Light leak', 'Light', 'Warm light drifting across'], ['vpulse', 'Pulse vignette', 'Light', 'Dark red edges beating'],
  ['hearts', 'Hearts', 'Particles', 'Hearts floating up'], ['confetti', 'Confetti', 'Particles', 'Falling confetti'], ['snow', 'Snow', 'Particles', 'Drifting snow'], ['rain', 'Rain', 'Particles', 'Falling rain'], ['sparkle', 'Sparkle', 'Particles', 'Twinkling stars'], ['ink', 'Ink drops', 'Particles', 'Black ink splats spreading']];
/* Effects a sticker can carry, for as long as it shows: everything but the whole-frame ones. */
const REEL_STK_TFX = REEL_TFX.filter(x => x[2] !== 'Particles' && !['mirror', 'kaleido', 'split4', 'tvoff', 'zblur'].includes(x[0]));
const _tfxBufs = {};
const tfxBuf = (n, w, h) => { let c = _tfxBufs[n]; if (!c) c = _tfxBufs[n] = document.createElement('canvas'); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return c; };
/* The frame as drawn so far, copied, so an effect can redraw it changed. Works in canvas pixels. */
const tfxSnap = (ctx) => { const cv = ctx.canvas, b = tfxBuf('snap', cv.width, cv.height), x = b.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, b.width, b.height); x.drawImage(cv, 0, 0); return b; };
const tfxTint = (src, col, n) => { const b = tfxBuf(n, src.width, src.height), x = b.getContext('2d'); x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, b.width, b.height); x.drawImage(src, 0, 0);
  x.globalCompositeOperation = 'multiply'; x.fillStyle = col; x.fillRect(0, 0, b.width, b.height); x.globalCompositeOperation = 'destination-in'; x.drawImage(src, 0, 0); x.globalCompositeOperation = 'source-over'; return b; };
const tfxSoft = (src, f, n) => { const w = Math.max(2, Math.round(src.width / f)), h = Math.max(2, Math.round(src.height / f)), b = tfxBuf(n, w, h), x = b.getContext('2d');
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'low'; x.clearRect(0, 0, w, h); x.drawImage(src, 0, 0, w, h); return b; };
function reelTfx(ctx, s, c, W, H, local, phase, ox = W / 2, oy = H / 2) {
  const L = c.tfx; if (!L || !L.length) return;
  for (const e of L) { if (local < e.at || local >= e.at + e.len) continue;
    const k = Math.min(W, H) / 1080, sp = e.sp || 1, lt = (local - e.at) * sp, u = Math.min(1, (local - e.at) / Math.max(0.05, e.len)), amt = e.amt ?? 0.7;
    const env = Math.min(1, (local - e.at) / 0.15, (e.at + e.len - local) / 0.15), a = amt * Math.max(0, env), f = Math.floor(lt * 24), K = e.k;
    if (phase === 'pre') {
      const zoom = (z) => { ctx.translate(ox, oy); ctx.scale(z, z); ctx.translate(-ox, -oy); }, turn = (r) => { ctx.translate(ox, oy); ctx.rotate(r); ctx.translate(-ox, -oy); };
      if (K === 'shake' || K === 'quake') { const m = (K === 'quake' ? 46 : 16) * k * a; ctx.translate((reelRnd(f) - 0.5) * m, (reelRnd(f + 7) - 0.5) * m); if (K === 'quake') zoom(1 + 0.05 * a); }
      else if (K === 'heart') { const b = lt % 1, p = Math.exp(-(((b - 0.08) / 0.06) ** 2)) + 0.7 * Math.exp(-(((b - 0.3) / 0.06) ** 2)); zoom(1 + 0.09 * a * p); }
      else if (K === 'punch') zoom(1 + 0.22 * a * Math.exp(-(lt % 0.6) * 9));
      else if (K === 'zin') zoom(1 + 0.45 * amt * Math.min(1, u * sp));
      else if (K === 'zout') zoom(1 + 0.45 * amt * (1 - Math.min(1, u * sp)));
      else if (K === 'wobble') turn(Math.sin(lt * 9) * 0.06 * a);
      else if (K === 'swing') turn(Math.sin(lt * 2.6) * 0.14 * a);
      else if (K === 'bounce') ctx.translate(0, -Math.abs(Math.sin(lt * 5)) * 60 * k * a);
      else if (K === 'spin') { zoom(1 + 0.3 * Math.sin(Math.min(1, u * sp) * Math.PI) * amt); turn(Math.min(1, u * sp) * Math.PI * 2 * (amt > 0 ? 1 : 0)); }
      else if (K === 'drift') { ctx.translate(Math.sin(lt * 0.9) * 40 * k * a, Math.cos(lt * 0.7) * 24 * k * a); zoom(1 + 0.06 * a); }
      continue; }
    const cv = ctx.canvas, CW = cv.width, CH = cv.height, sc = CW / W;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);   /* the rest work in canvas pixels */
    const fill = (col, al, op) => { ctx.globalAlpha = Math.max(0, Math.min(1, al)); if (op) ctx.globalCompositeOperation = op; ctx.fillStyle = col; ctx.fillRect(0, 0, CW, CH); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; };
    if (K === 'glitch' && reelRnd(f * 3) > 0.4 - a * 0.3) { const A = tfxSnap(ctx);
      for (let i = 0; i < 4 + Math.round(a * 6); i++) { const y = reelRnd(f + i) * CH, h = (8 + reelRnd(f + i * 9) * 90) * k * sc, dx = (reelRnd(f + i * 5) - 0.5) * 140 * k * sc * a; ctx.drawImage(A, 0, y, CW, h, dx, y, CW, h); }
      ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = 0.45 * a; ctx.fillStyle = reelRnd(f) > 0.5 ? '#ff0040' : '#00e5ff'; ctx.fillRect(0, reelRnd(f + 2) * CH, CW, 10 * k * sc); }
    else if (K === 'rgb' || K === 'vhs') { const A = tfxSnap(ctx), d = (K === 'vhs' ? 6 : 14 + Math.sin(lt * 6) * 8) * k * sc * a, R = tfxTint(A, '#ff0000', 'r'), G = tfxTint(A, '#00ff00', 'g'), B = tfxTint(A, '#0000ff', 'b');
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, CW, CH); ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(R, -d, 0); ctx.drawImage(G, 0, 0); ctx.drawImage(B, d, 0); ctx.globalCompositeOperation = 'source-over';
      if (K === 'vhs') { ctx.fillStyle = 'rgba(0,0,0,.2)'; const st = 6 * k * sc; for (let y = (lt * 40 * k * sc) % st; y < CH; y += st) ctx.fillRect(0, y, CW, st / 2);
        const by = ((lt * 0.35) % 1) * CH, bh = 40 * k * sc; ctx.drawImage(A, 0, by, CW, bh, (reelRnd(f) - 0.5) * 30 * k * sc * a, by, CW, bh); fill('#fff', 0.05 * a); } }
    else if (K === 'pixel') { const A = tfxSnap(ctx), n = 4 + a * 40, b = tfxSoft(A, n * sc, 'px'); ctx.imageSmoothingEnabled = false; ctx.drawImage(b, 0, 0, CW, CH); ctx.imageSmoothingEnabled = true; }
    else if (K === 'blur' || K === 'glow') { const A = tfxSnap(ctx), b1 = tfxSoft(A, 1 + a * (K === 'glow' ? 10 : 14), 'bl1'), b2 = tfxSoft(b1, 2, 'bl2');
      if (K === 'blur') ctx.drawImage(b2, 0, 0, CW, CH); else { ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = 0.7 * a; ctx.drawImage(b2, 0, 0, CW, CH); } }
    else if (K === 'zblur') { const A = tfxSnap(ctx); ctx.globalAlpha = 0.22; for (let i = 1; i <= 6; i++) { const z = 1 + i * 0.025 * a; ctx.drawImage(A, (CW - CW * z) / 2, (CH - CH * z) / 2, CW * z, CH * z); } }
    else if (K === 'ghost') { const A = tfxSnap(ctx), d = (20 + 30 * Math.sin(lt * 2)) * k * sc * a; ctx.globalAlpha = 0.45 * a; ctx.drawImage(A, d, -d * 0.3); }
    else if (K === 'mirror') { const A = tfxSnap(ctx); ctx.globalAlpha = a > 0.05 ? 1 : 0; ctx.translate(CW, 0); ctx.scale(-1, 1); ctx.drawImage(A, 0, 0, CW / 2, CH, 0, 0, CW / 2, CH); }
    else if (K === 'kaleido') { const A = tfxSnap(ctx), hw = CW / 2, hh = CH / 2; if (a > 0.05) for (const [fx2, fy2] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { ctx.save(); ctx.translate(hw, hh); ctx.scale(fx2, fy2); ctx.drawImage(A, 0, 0, hw, hh, -hw, -hh, hw, hh); ctx.restore(); } }
    else if (K === 'split4') { const A = tfxSnap(ctx); if (a > 0.05) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, CW, CH); for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) ctx.drawImage(A, x * CW / 2, y * CH / 2, CW / 2, CH / 2); } }
    else if (K === 'tvoff') { const A = tfxSnap(ctx), q = Math.min(1, u * sp), sy = q < 0.6 ? 1 : Math.max(0.004, 1 - (q - 0.6) / 0.35), sx = q < 0.95 ? 1 : Math.max(0, 1 - (q - 0.95) / 0.05);
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, CW, CH); ctx.drawImage(A, (CW - CW * sx) / 2, (CH - CH * sy) / 2, CW * sx, CH * sy); if (q > 0.6) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = (q - 0.6) * 1.5; ctx.fillStyle = '#fff'; ctx.fillRect((CW - CW * sx) / 2, (CH - CH * sy) / 2, CW * sx, CH * sy); } }
    else if (K === 'bw') fill('#808080', a, 'saturation');
    else if (K === 'sepia') { fill('#808080', a, 'saturation'); fill('#9c6b30', 0.55 * a, 'color'); }
    else if (K === 'invert') fill('#ffffff', a, 'difference');
    else if (K === 'hue') fill(`hsl(${(lt * 120) % 360},100%,50%)`, 0.85 * a, 'hue');
    else if (K === 'flash') fill('#ffffff', amt * Math.exp(-(lt % Math.max(0.3, 1.6 / sp)) * 7));
    else if (K === 'strobe') fill('#ffffff', (Math.floor(lt * 10) % 2) * 0.65 * a);
    else if (K === 'fadeb') fill('#000000', Math.min(1, u * sp) * amt);
    else if (K === 'fadew') fill('#ffffff', Math.min(1, u * sp) * amt);
    else if (K === 'burn' || K === 'leak') { const x = CW * (0.5 + 0.5 * Math.sin(lt * 0.8)), y = CH * (K === 'burn' ? (reelRnd(Math.floor(lt * 3)) > 0.5 ? 0.05 : 0.95) : 0.3 + 0.2 * Math.cos(lt)), g = ctx.createRadialGradient(x, y, 0, x, y, CW * (K === 'burn' ? 0.8 : 0.9));
      g.addColorStop(0, K === 'burn' ? 'rgba(255,190,90,.95)' : 'rgba(255,150,60,.5)'); g.addColorStop(0.4, K === 'burn' ? 'rgba(255,80,20,.55)' : 'rgba(255,60,90,.18)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = a * (K === 'burn' ? 0.75 + 0.25 * reelRnd(f) : 1); ctx.fillStyle = g; ctx.fillRect(0, 0, CW, CH); }
    else if (K === 'vpulse') { const b = lt % 1, p = Math.exp(-(((b - 0.08) / 0.07) ** 2)) + 0.7 * Math.exp(-(((b - 0.3) / 0.07) ** 2)), g = ctx.createRadialGradient(CW / 2, CH / 2, CW * (0.42 - 0.12 * p), CW / 2, CH / 2, CH * 0.62);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(90,0,10,${0.85 * a})`); ctx.fillStyle = g; ctx.fillRect(0, 0, CW, CH); }
    else if (['hearts', 'confetti', 'snow', 'rain', 'sparkle', 'ink'].includes(K)) { const n = K === 'rain' ? 70 : K === 'snow' ? 60 : K === 'ink' ? 8 : 24, ks = k * sc; ctx.globalAlpha = Math.min(1, env * 1.2);
      for (let i = 0; i < n; i++) { const r1 = reelRnd(i + 1), r2 = reelRnd(i + 31), r3 = reelRnd(i + 77);
        if (K === 'hearts') { const ph = (lt * 0.22 * (0.7 + r2) + r1) % 1, x = (r3 * CW) + Math.sin(lt * 2 + i) * 20 * ks, y = CH * (1.1 - ph * 1.25), z = (18 + r2 * 26) * ks * (0.5 + amt);
          ctx.save(); ctx.translate(x, y); ctx.globalAlpha = Math.sin(ph * Math.PI) * env; ctx.fillStyle = i % 3 ? '#ff4f7b' : '#ff9eb5'; ctx.beginPath(); ctx.moveTo(0, z * 0.3); ctx.bezierCurveTo(0, -z * 0.2, -z, -z * 0.2, -z, z * 0.25); ctx.bezierCurveTo(-z, z * 0.7, 0, z, 0, z * 1.2); ctx.bezierCurveTo(0, z, z, z * 0.7, z, z * 0.25); ctx.bezierCurveTo(z, -z * 0.2, 0, -z * 0.2, 0, z * 0.3); ctx.fill(); ctx.restore(); }
        else if (K === 'confetti') { const ph = (lt * 0.3 * (0.6 + r2) + r1) % 1, x = r3 * CW + Math.sin(lt * 3 + i) * 30 * ks, y = CH * (ph * 1.2 - 0.1), z = (18 + r2 * 22) * ks * (0.6 + amt * 0.6);
          ctx.save(); ctx.translate(x, y); ctx.rotate(lt * 4 * (r1 - 0.5) + i); ctx.fillStyle = ['#ff4f7b', '#ffd23f', '#1fb5a8', '#3b5bdb', '#ffffff'][i % 5]; ctx.fillRect(-z / 2, -z * 0.3, z, z * 0.6 * Math.abs(Math.cos(lt * 5 + i))); ctx.restore(); }
        else if (K === 'snow') { const ph = (lt * 0.12 * (0.5 + r2) + r1) % 1, x = (r3 * CW + Math.sin(lt + i) * 40 * ks) % CW, y = CH * (ph * 1.1 - 0.05), z = (2 + r2 * 5) * ks; ctx.fillStyle = '#fff'; ctx.globalAlpha = 0.85 * env; ctx.beginPath(); ctx.arc(x, y, z, 0, 7); ctx.fill(); }
        else if (K === 'rain') { const ph = (lt * 1.6 * (0.7 + r2) + r1) % 1, x = r3 * CW * 1.2 - CW * 0.1 + ph * 60 * ks, y = CH * (ph * 1.2 - 0.1), l = (30 + r2 * 40) * ks; ctx.strokeStyle = 'rgba(210,230,255,.8)'; ctx.lineWidth = 3.5 * ks; ctx.globalAlpha = Math.min(1, env * (0.4 + amt)); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - l * 0.25, y - l); ctx.stroke(); }
        else if (K === 'sparkle') { const ph = (lt * 1.4 + r1) % 1, al = Math.sin(ph * Math.PI), x = r3 * CW, y = r2 * CH, z = (6 + reelRnd(i + 9) * 12) * ks * al * (0.5 + amt); if (z < 0.5) continue; ctx.globalAlpha = al * env; ctx.fillStyle = '#fff'; ctx.beginPath();
          ctx.moveTo(x, y - z * 2); ctx.lineTo(x + z * 0.35, y - z * 0.35); ctx.lineTo(x + z * 2, y); ctx.lineTo(x + z * 0.35, y + z * 0.35); ctx.lineTo(x, y + z * 2); ctx.lineTo(x - z * 0.35, y + z * 0.35); ctx.lineTo(x - z * 2, y); ctx.lineTo(x - z * 0.35, y - z * 0.35); ctx.fill(); }
        else if (K === 'ink') { const t0 = r1 * 0.8, q = Math.max(0, Math.min(1, (lt * 0.8 - t0) * 2)); if (!q) continue; const x = r3 * CW, y = r2 * CH, z = (60 + r1 * 120) * ks * (0.4 + amt) * (1 - Math.pow(1 - q, 3));
          ctx.globalAlpha = 0.85 * env; ctx.fillStyle = '#0b0b0b'; ctx.beginPath(); for (let j = 0; j <= 18; j++) { const th = j / 18 * Math.PI * 2, rr2 = z * (0.7 + 0.3 * reelRnd(i * 40 + j)); j ? ctx.lineTo(x + Math.cos(th) * rr2, y + Math.sin(th) * rr2) : ctx.moveTo(x + Math.cos(th) * rr2, y + Math.sin(th) * rr2); } ctx.fill(); } } }
    ctx.restore(); }
}
let _grain = null;
function reelGrain() {   // a small noise tile, made once
  if (_grain) return _grain;
  _grain = document.createElement('canvas'); _grain.width = _grain.height = 128;
  const x = _grain.getContext('2d'), d = x.createImageData(128, 128);
  for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 40; }
  x.putImageData(d, 0, 0); return _grain;
}
const reelRnd = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };   // steady per frame number
// Before the picture: camera moves.
function reelFxPre(ctx, c, W, H, local) {
  const fx = c.fx || [];
  if (fx.includes('shake')) { const f = Math.floor(local * 24), k = Math.min(W, H) / 1080; ctx.translate((reelRnd(f) - 0.5) * 14 * k, (reelRnd(f + 7) - 0.5) * 14 * k); }
  if (fx.includes('pulse')) { const z = 1 + 0.035 * (0.5 + 0.5 * Math.sin(local * Math.PI * 4)); ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2); }
}
// After the picture: looks laid over it.
function reelFxPost(ctx, s, c, W, H, local) {
  const fx = c.fx || []; if (!fx.length) return;
  const k = Math.min(W, H) / 1080, f = Math.floor(local * 24);
  if (fx.includes('glitch') && reelRnd(f * 3) > 0.55) {
    for (let i = 0; i < 5; i++) { const y = reelRnd(f + i) * H, h = (10 + reelRnd(f + i * 9) * 70) * k, dx = (reelRnd(f + i * 5) - 0.5) * 80 * k;
      ctx.drawImage(ctx.canvas, 0, y * ctx.canvas.height / H, ctx.canvas.width, h * ctx.canvas.height / H, dx, y, W, h); }
    ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = 0.35;
    ctx.fillStyle = reelRnd(f) > 0.5 ? '#ff0040' : '#00e5ff'; ctx.fillRect(0, reelRnd(f + 2) * H, W, 6 * k); ctx.restore();
  }
  if (fx.includes('leak')) {
    const a = local * 0.6, x = W * (0.5 + 0.5 * Math.sin(a)), y = H * (0.3 + 0.2 * Math.cos(a * 1.3));
    const g = ctx.createRadialGradient(x, y, 0, x, y, W * 0.9);
    g.addColorStop(0, 'rgba(255,150,60,.45)'); g.addColorStop(0.5, 'rgba(255,60,90,.15)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
  }
  if (fx.includes('sparkle')) {
    ctx.save(); ctx.fillStyle = '#fff';
    for (let i = 0; i < 14; i++) { const ph = (local * 1.5 + reelRnd(i * 3)) % 1, a = Math.sin(ph * Math.PI), x = reelRnd(i + 1) * W, y = reelRnd(i + 50) * H, r = (6 + reelRnd(i + 9) * 10) * k * a;
      if (r < 0.5) continue; ctx.globalAlpha = a * 0.9; ctx.beginPath();
      ctx.moveTo(x, y - r * 2); ctx.lineTo(x + r * 0.35, y - r * 0.35); ctx.lineTo(x + r * 2, y); ctx.lineTo(x + r * 0.35, y + r * 0.35);
      ctx.lineTo(x, y + r * 2); ctx.lineTo(x - r * 0.35, y + r * 0.35); ctx.lineTo(x - r * 2, y); ctx.lineTo(x - r * 0.35, y - r * 0.35); ctx.fill(); }
    ctx.restore();
  }
  if (fx.includes('scan')) {
    ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.22)'; const st = 6 * k;
    for (let y = (local * 40 * k) % st; y < H; y += st) ctx.fillRect(0, y, W, st / 2);
    ctx.globalAlpha = 0.08; ctx.fillStyle = '#7fd'; ctx.fillRect(0, ((local * 0.4) % 1) * H, W, 40 * k); ctx.restore();
  }
  if (fx.includes('grain')) {
    const g = reelGrain(), pat = ctx.createPattern(g, 'repeat');
    ctx.save(); ctx.translate(reelRnd(f) * 128, reelRnd(f + 3) * 128); ctx.globalCompositeOperation = 'overlay'; ctx.fillStyle = pat; ctx.fillRect(-128, -128, W + 256, H + 256); ctx.restore();
  }
  if (fx.includes('flicker')) { ctx.save(); ctx.fillStyle = `rgba(0,0,0,${0.04 + reelRnd(f) * 0.14})`; ctx.fillRect(0, 0, W, H); ctx.restore(); }
  if (fx.includes('vignette')) {
    const g = ctx.createRadialGradient(W / 2, H / 2, W * 0.35, W / 2, H / 2, H * 0.62);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.7)');
    ctx.save(); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
  }
  if (fx.includes('bars')) { ctx.save(); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H * 0.11); ctx.fillRect(0, H * 0.89, W, H * 0.11); ctx.restore(); }
  if (fx.includes('frame')) { ctx.save(); ctx.strokeStyle = s.accent; ctx.lineWidth = 14 * k; ctx.strokeRect(28 * k, 28 * k, W - 56 * k, H - 56 * k); ctx.restore(); }
}
/* Fonts for cards and captions: [key, label, css family, Google Fonts spec or '' when built in]. */
const REEL_FONTS = [['display', 'Tattoo', "'Pirata One', serif", ''], ['clean', 'Clean', 'Inter, system-ui, sans-serif', ''],
  ['blackletter', 'Blackletter', "'UnifrakturMaguntia', serif", 'UnifrakturMaguntia'], ['bebas', 'Bold condensed', "'Bebas Neue', sans-serif", 'Bebas Neue'],
  ['anton', 'Impact', "'Anton', sans-serif", 'Anton'], ['oswald', 'Oswald', "'Oswald', sans-serif", 'Oswald:wght@400;700'],
  ['montserrat', 'Modern', "'Montserrat', sans-serif", 'Montserrat:wght@400;800'], ['playfair', 'Elegant serif', "'Playfair Display', serif", 'Playfair Display:wght@400;700'],
  ['cinzel', 'Classic', "'Cinzel', serif", 'Cinzel:wght@400;700'], ['vibes', 'Script', "'Great Vibes', cursive", 'Great Vibes'],
  ['dancing', 'Handwriting', "'Dancing Script', cursive", 'Dancing Script:wght@700'], ['pacifico', 'Retro script', "'Pacifico', cursive", 'Pacifico'],
  ['marker', 'Marker', "'Permanent Marker', cursive", 'Permanent Marker'], ['caveat', 'Note', "'Caveat', cursive", 'Caveat:wght@700'],
  ['rye', 'Western', "'Rye', serif", 'Rye'], ['typewriter', 'Typewriter', "'Special Elite', monospace", 'Special Elite'],
  ['monoton', 'Neon sign', "'Monoton', sans-serif", 'Monoton'], ['bungee', 'Street', "'Bungee', sans-serif", 'Bungee']];
// Built in, then fonts imported in the design studio or here (key 'u:<name>'), which load from the media folder.
const reelFontsAll = () => [...REEL_FONTS, ...(typeof DZF !== 'undefined' ? DZF.custom() : []).map(f => ['u:' + f.name, f.name, `'${f.name}'`, ''])];
const reelFontDef = (key) => reelFontsAll().find(f => f[0] === key) || REEL_FONTS[0];
const _reelFontsAsked = new Set();
// Loads a font's file (once) and redraws when it arrives.
function reelFontLoad(key) {
  if (String(key).startsWith('u:')) { if (_reelFontsAsked.has(key) || typeof DZF === 'undefined') return Promise.resolve(); _reelFontsAsked.add(key);
    return DZF.load(key.slice(2)).catch(() => {}).then(() => { if (!R.playing) reelRender(); }); }
  const [, , fam, g] = reelFontDef(key); if (!g || _reelFontsAsked.has(key)) return Promise.resolve();
  _reelFontsAsked.add(key);
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=' + g.replace(/ /g, '+') + '&display=swap';
  document.head.appendChild(l);
  return new Promise(r => { l.onload = r; l.onerror = r; setTimeout(r, 4000); }).then(() => document.fonts.load(`700 40px ${fam}`)).catch(() => {}).then(() => { if (!R.playing) reelRender(); });
}
const REEL_FILTER_CSS = Object.fromEntries(REEL_FILTERS.map(([k, , f]) => [k, f]));
const REEL_CAP_PX = { s: 60, m: 78, l: 100 };
const REEL_COLORS = ['#e9e3d6', '#ffffff', '#1fb5a8', '#f0c75e', '#d2453b'];
/* Reel sizes: [key, label, where it is used, width, height at 1080p]. The preview keeps its long side at 960. */
const REEL_SIZES = [['9:16', 'Vertical 9:16', 'Reels, TikTok, Shorts, Stories', 1080, 1920], ['4:5', 'Portrait 4:5', 'Instagram and Facebook feed', 1080, 1350],
  ['1:1', 'Square 1:1', 'Feed posts, carousels', 1080, 1080], ['16:9', 'Landscape 16:9', 'YouTube, Facebook video', 1920, 1080]];
let PREVIEW_W = 540, PREVIEW_H = 960;
const reelSize = (k) => REEL_SIZES.find(x => x[0] === k) || REEL_SIZES[0];
function reelSetAspect(k) { const [, , , w, h] = reelSize(k); R.ar = reelSize(k)[0]; const f = 960 / Math.max(w, h); PREVIEW_W = Math.round(w * f); PREVIEW_H = Math.round(h * f); }

const R = {
  clips: [], sel: -1, tab: 'edit', seq: 0,
  pick: null,             // timeline selection: { kind: 'clip'|'intro'|'outro'|'trans', key }
  trans: {},              // per-boundary overrides { type, dir, dur }, keyed by the incoming segment's key
  ovl: [],                // text and stickers over the whole reel: sticker fields + t0, t1 (seconds on the reel)
  aud: [],                // sound tracks: { id, row 0|1, name, ref, buffer, t0, off, len, vol, fadeIn, fadeOut }
  audNodes: [],
  music: null,            // { name, buffer, offset, vol }
  playing: false, t: 0, t0: 0, raf: 0,
  actx: null, master: null, musicNode: null, recDest: null,
  recording: false, cancel: false
};

function reelStyle() {
  let s = {}; try { s = JSON.parse(Settings.get('reel_style', '{}')); } catch {}
  if (!('wmMode' in s) && s.watermark === false) s.wmMode = 'off';   // older saved styles had an on/off watermark
  const out = { ...REEL_STYLE_DEFAULTS, ...s };
  out.introBg = { ...REEL_CARD_BG, ...s.introBg }; out.outroBg = { ...REEL_CARD_BG, ...s.outroBg };
  return out;
}
function reelSetStyle(k, v) { const s = reelStyle(); s[k] = v; Settings.set('reel_style', JSON.stringify(s)); }

// Saved images (logo, card backgrounds) decoded once and cached; the preview redraws when one arrives.
const reelImgs = new Map();
function reelImg(ref) {
  if (!ref) return null;
  const hit = reelImgs.get(ref);
  if (hit) return hit.ok ? hit.img : null;
  const rec = { img: new Image(), ok: false };
  reelImgs.set(ref, rec);
  Media.url(ref).then(u => { if (!u) return; rec.img.onload = () => { rec.ok = true; if (!R.playing) reelRender(); }; rec.img.src = u; });
  return null;
}

/* ---------- Timeline ---------- */
/* Speed ramps: c.curve = [{ s, y }], points at s seconds into the video file (so trimming and splitting keep them in
   place), y from -1 (a quarter of the clip's speed) through 0 (its speed) to 1 (four times). Between points the speed
   eases smoothly; before the first and after the last it holds. A table of the reel time at each step through the file
   turns reel time into file time and back. */
const _curveT = new WeakMap(), REEL_CURVE_N = 400;
const reelCurved = (c) => c?.type === 'video' && c.curve?.length > 0;
function reelCurveY(c, s) { const P = c.curve; if (!P?.length) return 0; if (s <= P[0].s) return P[0].y; const L = P[P.length - 1]; if (s >= L.s) return L.y;
  for (let i = 1; i < P.length; i++) if (s <= P[i].s) { const a = P[i - 1], b = P[i], u = (s - a.s) / ((b.s - a.s) || 1), e = u * u * (3 - 2 * u); return a.y + (b.y - a.y) * e; }
  return 0; }
const reelSpeedAtSrc = (c, s) => (c.speed || 1) * Math.pow(2, 2 * reelCurveY(c, s));
function reelCurveTable(c) { const key = JSON.stringify([c.curve, c.speed, c.inP, c.outP]); let t = _curveT.get(c); if (t?.key === key) return t;
  const N = REEL_CURVE_N, ds = (c.outP - c.inP) / N, T = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) T[i + 1] = T[i] + ds / reelSpeedAtSrc(c, c.inP + (i + 0.5) * ds);
  t = { key, T, ds, N }; _curveT.set(c, t); return t; }
/* Where in the file the clip is, `local` seconds into it on the reel; and how fast it plays there. */
function clipSrcAt(c, local) { if (!reelCurved(c)) return c.inP + local * (c.speed || 1);
  const { T, ds, N } = reelCurveTable(c); if (local <= 0) return c.inP; if (local >= T[N]) return c.outP;
  let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= local) lo = m; else hi = m; }
  return c.inP + (lo + (local - T[lo]) / ((T[hi] - T[lo]) || 1)) * ds; }
const clipRateAt = (c, local) => reelCurved(c) ? reelSpeedAtSrc(c, clipSrcAt(c, local)) : (c.speed || 1);
const clipDur = (c) => c.type === 'video' ? Math.max(0.3, reelCurved(c) ? reelCurveTable(c).T[REEL_CURVE_N] : (c.outP - c.inP) / (c.speed || 1)) : c.dur;
function reelSegments() {
  const s = reelStyle(), segs = [];
  let t = 0;
  const push = (seg) => { seg.start = t; t += seg.dur; segs.push(seg); };
  if (s.intro) push({ kind: 'intro', key: 'intro', dur: +s.introDur || 1.6 });
  for (const c of R.clips) {
    /* Bleed: with a transition that shows this clip coming in over the last one, it can start playing that much of the
       way through the transition (seg.pre seconds early) and carry on from there, so its own time on the reel is shorter. */
    const g = { kind: 'clip', key: c.id, clip: c, dur: clipDur(c) }, pv = segs[segs.length - 1];
    if (pv) { const tr = reelTrans(s, g); if (tr.bleed > 0 && REEL_OVER.includes(tr.type)) { const T = Math.max(0.05, Math.min(tr.dur, g.dur / 2, pv.dur / 2)); g.pre = Math.min(T * tr.bleed, g.dur / 3); g.dur -= g.pre; } }
    push(g);
  }
  if (s.outro) push({ kind: 'outro', key: 'outro', dur: +s.outroDur || 2.4 });
  return { segs, total: t };
}
// Transition INTO a segment: its own override in R.trans (keyed by seg.key), else the style default.
const REEL_DIPS = ['fade', 'flash', 'zoom', 'spin', 'blur', 'glitch'];
// Transitions where the next segment shows over the end of this one.
const REEL_OVER = ['wipe', 'slide', 'dissolve', 'iris', 'doors', 'whip', 'heart'];
function reelTrans(s, seg) {
  const o = R.trans[seg.key] || {};
  return { type: o.type ?? s.transition, dir: o.dir ?? s.transDir, dur: +(o.dur ?? s.transDur) || 0.32, bleed: Math.max(0, Math.min(1, +(o.bleed ?? 0) || 0)) };
}
function reelSegAt(segs, t) {
  for (const s of segs) if (t < s.start + s.dur) return s;
  return segs[segs.length - 1];
}

/* ---------- Drawing ---------- */
// key: a REEL_FONTS key (a caption's own font) or the style's font when left out.
const reelFont = (s, px, weight = 700, key) => { const k = key || s.font, [, , fam, g] = reelFontDef(k); if (g || String(k).startsWith('u:')) reelFontLoad(k);
  return k === 'display' ? `${px}px ${fam}` : `${weight} ${px}px ${fam}`; };

// Soft background blur. Drawn at 180x320 (cheap every frame), blurred there, then scaled up smoothly.
// Where canvas filters are missing (older Safari), halving the image a few times and scaling it
// back up gives a similar soft result without the blocky look of one big stretch.
let _blurA, _blurB;
let BLUR_W = 180, BLUR_H = 320;
const canFilter = (() => { try { const x = document.createElement('canvas').getContext('2d'); x.filter = 'blur(2px)'; return x.filter === 'blur(2px)'; } catch { return false; } })();
function blurredCover(ctx, el, sw, sh, W, H) {
  _blurA ||= document.createElement('canvas'); _blurB ||= document.createElement('canvas');
  BLUR_W = Math.round(320 * W / Math.max(W, H)); BLUR_H = Math.round(320 * H / Math.max(W, H));
  const sc = Math.max(BLUR_W / sw, BLUR_H / sh) * 1.15;   // slight overscan hides soft edges
  _blurA.width = BLUR_W; _blurA.height = BLUR_H;
  const a = _blurA.getContext('2d');
  a.imageSmoothingEnabled = true; a.imageSmoothingQuality = 'high';
  if (canFilter) {
    a.filter = 'blur(9px)';
    a.drawImage(el, (BLUR_W - sw * sc) / 2, (BLUR_H - sh * sc) / 2, sw * sc, sh * sc);
  } else {
    a.drawImage(el, (BLUR_W - sw * sc) / 2, (BLUR_H - sh * sc) / 2, sw * sc, sh * sc);
    const b = _blurB.getContext('2d');
    for (const f of [4, 8]) {   // down to 1/4 and 1/8, then back up, each step smoothed
      _blurB.width = BLUR_W / f; _blurB.height = BLUR_H / f;
      b.imageSmoothingEnabled = true; b.imageSmoothingQuality = 'high';
      b.drawImage(_blurA, 0, 0, _blurB.width, _blurB.height);
      a.clearRect(0, 0, BLUR_W, BLUR_H); a.drawImage(_blurB, 0, 0, BLUR_W, BLUR_H);
    }
  }
  ctx.save();
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(_blurA, 0, 0, W, H);
  ctx.filter = 'none';
  ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

// Draws a clip into W x H. Rotation (0/90/180/270) and mirror are applied around the centre;
// for 90/270 the image is fitted into the swapped box so it still fills the frame.
/* A small still of a picture or video frame, as a data URL: what the timeline shows. A phone photo drawn full size
   into every timeline block made picking a clip slow once a reel had many of them. */
function reelMini(el, w, h, H = 96) { try { const c = document.createElement('canvas'); c.height = H; c.width = Math.max(1, Math.round(H * w / h)) || 54; c.getContext('2d').drawImage(el, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.72); } catch { return ''; } }
/* The same picture at a small size (a canvas), kept with the clip: filter previews draw from it, not the full photo. */
function reelSmall(c, H = 200) { if (c.type !== 'image' || !c.el || !c.w) return null; if (c._sm?.src === c.el) return c._sm;
  try { const k = Math.min(1, H / c.h), cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(c.w * k)); cv.height = Math.max(1, Math.round(c.h * k)); cv.getContext('2d').drawImage(c.el, 0, 0, cv.width, cv.height); return c._sm = { src: c.el, cv }; } catch { return null; } }
function drawMedia(ctx, c, W, H, p) {
  if (c.type === 'blank') {   // a plain page: one colour, or a gradient from top to bottom
    if (c.bg2) { const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, c.bg || '#111'); g.addColorStop(1, c.bg2); ctx.fillStyle = g; } else ctx.fillStyle = c.bg || '#111';
    ctx.fillRect(0, 0, W, H); return;
  }
  const el = c.el, sw = c.w, sh = c.h;
  if (!sw || !sh) return;
  let z = 1, ox = 0;
  if (c.motion === 'in') z = 1 + 0.12 * p;
  else if (c.motion === 'out') z = 1.12 - 0.12 * p;
  else if (c.motion === 'pan') { z = 1.12; ox = (p - 0.5) * 2; }
  const rot = c.rot || 0, BW = rot % 180 ? H : W, BH = rot % 180 ? W : H;
  ctx.save();
  ctx.translate(W / 2, H / 2);
  if (rot || c.ang) ctx.rotate((rot + (c.ang || 0)) * Math.PI / 180);   /* quarter turns, then a free turn (ang) */
  if (c.flip || c.flipv) ctx.scale(c.flip ? -1 : 1, c.flipv ? -1 : 1);
  if ((c.op ?? 1) < 1) ctx.globalAlpha = c.op;
  ctx.translate(-BW / 2, -BH / 2);
  ctx.filter = reelClipFilter(c, W);
  if (c.fx?.includes('blurin') && p < 0.3) ctx.filter = (ctx.filter === 'none' ? '' : ctx.filter + ' ') + `blur(${(1 - p / 0.3) * 14 * Math.min(W, H) / 1080}px)`;
  const zz = c.zoom || 1; if (zz !== 1 || c.ox || c.oy) { ctx.translate(BW / 2 + (c.ox || 0) * BW, BH / 2 + (c.oy || 0) * BH); ctx.scale(zz, zz); ctx.translate(-BW / 2, -BH / 2); }
  if (c.fit === 'blur' || c.fit === 'plain') {
    if (c.fit === 'blur') blurredCover(ctx, el, sw, sh, BW, BH);   // takes the clip's look too, so B&W stays B&W
    else { ctx.fillStyle = c.bg || '#000'; ctx.fillRect(0, 0, BW, BH); }
    const sc = Math.min(BW / sw, BH / sh) * (0.94 + (z - 1) * 0.5);
    const dw = sw * sc, dh = sh * sc;
    ctx.drawImage(el, (BW - dw) / 2 + ox * BW * 0.02, (BH - dh) / 2, dw, dh);
  } else {
    const sc = Math.max(BW / sw, BH / sh) * z;
    const dw = sw * sc, dh = sh * sc;
    const slack = (dw - BW) / 2;
    ctx.drawImage(el, (BW - dw) / 2 + ox * slack, (BH - dh) / 2, dw, dh);
  }
  ctx.restore();
}

// Background image on an intro/outro card: cover-fit, then zoom, rotate, mirror, at the chosen opacity.
function drawCardBg(ctx, bg, W, H) {
  const img = reelImg(bg.ref); if (!img) return;
  const rot = bg.rot || 0, BW = rot % 180 ? H : W, BH = rot % 180 ? W : H;
  const sc = Math.max(BW / img.naturalWidth, BH / img.naturalHeight) * (bg.zoom || 1);
  ctx.save();
  ctx.globalAlpha = bg.op;
  ctx.translate(W / 2, H / 2);
  if (rot) ctx.rotate(rot * Math.PI / 180);
  if (bg.flip) ctx.scale(-1, 1);
  ctx.drawImage(img, -img.naturalWidth * sc / 2, -img.naturalHeight * sc / 2, img.naturalWidth * sc, img.naturalHeight * sc);
  ctx.restore();
}

// Logo scaled to fit a box, centred on (cx, cy).
/* Big pictures drawn small (logos, stickers): shrunk in halves first and kept, so they stay sharp instead of
   jagged and shimmering, which a single big step down gives. Cached per picture and size (in steps of 16 px). */
const _hq = new WeakMap();
function reelHQ(img, w) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height; if (!iw || !w || w * 1.6 >= iw) return img;
  let m = _hq.get(img); if (!m) _hq.set(img, m = new Map());
  const tw = Math.max(16, Math.ceil(w / 16) * 16); if (m.has(tw)) return m.get(tw);
  let src = img, cw = iw, ch = ih;
  while (cw / 2 >= tw) { const c = document.createElement('canvas'); c.width = Math.round(cw / 2); c.height = Math.round(ch / 2);
    const x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); src = c; cw = c.width; ch = c.height; }
  if (m.size > 12) m.clear(); m.set(tw, src); return src;
}
function drawLogo(ctx, img, cx, cy, maxW, maxH) {
  const sc = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
  const w = img.naturalWidth * sc, h = img.naturalHeight * sc;
  ctx.drawImage(reelHQ(img, w), cx - w / 2, cy - h / 2, w, h);
}

/* o: { font, look, upto } for captions. look: outline (default) | shadow | box | neon | plain | accent box.
   upto: how many characters show (typewriter). */
function textBlock(ctx, s, lines, x, y, px, color, align = 'center', o = {}) {
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.font = reelFont(s, px, 700, o.font);
  ctx.lineJoin = 'round';
  let left = o.upto ?? Infinity;
  lines.forEach((ln0, i) => {
    const ln = left >= ln0.length ? ln0 : ln0.slice(0, Math.max(0, left)); left -= ln0.length + 1;
    if (!ln) return;
    const yy = y + i * px * 1.12, look = o.look || 'outline';
    ctx.save();
    if (look === 'box' || look === 'abox') {
      const w = ctx.measureText(ln0).width, pad = px * 0.28, bx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
      ctx.fillStyle = look === 'abox' ? s.accent : 'rgba(0,0,0,.72)';
      ctx.beginPath(); (ctx.roundRect ? ctx.roundRect(bx - pad, yy - px * 0.62, w + pad * 2, px * 1.2, px * 0.2) : ctx.rect(bx - pad, yy - px * 0.62, w + pad * 2, px * 1.2)); ctx.fill();
      ctx.fillStyle = look === 'abox' ? '#0b0d0e' : color; ctx.fillText(ln, x, yy);
    } else if (look === 'neon') {
      ctx.shadowColor = s.accent; ctx.shadowBlur = px * 0.5; ctx.fillStyle = color; ctx.fillText(ln, x, yy); ctx.shadowBlur = px * 0.2; ctx.fillText(ln, x, yy);
    } else if (look === 'shadow') {
      ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = px * 0.25; ctx.shadowOffsetY = px * 0.06; ctx.fillStyle = color; ctx.fillText(ln, x, yy);
    } else if (look === 'plain') {
      ctx.fillStyle = color; ctx.fillText(ln, x, yy);
    } else {
      ctx.lineWidth = px * 0.14; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText(ln, x, yy);
      ctx.fillStyle = color; ctx.fillText(ln, x, yy);
    }
    ctx.restore();
  });
}
function wrap(ctx, text, maxW) {
  const words = String(text).split(/\s+/), lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && cur) { lines.push(cur); cur = w; } else cur = test;
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 4);
}

function drawCard(ctx, s, W, H, p, kind) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#0c0f10'); g.addColorStop(1, '#13181a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.8, H * 0.15, 0, W * 0.8, H * 0.15, W);
  glow.addColorStop(0, s.accent + '40'); glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  drawCardBg(ctx, kind === 'intro' ? s.introBg : s.outroBg, W, H);
  // Starts partly visible so a paused preview at 0:00 still shows the card.
  const k = Math.min(W, H) / 1080, ease = 1 - Math.pow(1 - Math.min(1, 0.3 + p * 2.2), 3);
  ctx.save();
  ctx.globalAlpha = ease;
  ctx.translate(0, (1 - ease) * 40 * k);
  const logo = s.cardLogo ? reelImg(reelLogoRef(s)) : null;
  if (logo) drawLogo(ctx, logo, W / 2, H * 0.25, W * 0.5, H * 0.16);
  // The text group (title, accent rule, handle) can be moved and scaled on the preview.
  const L = cardLayout(s, kind, W, H);
  ctx.translate(L.cx, L.cy); ctx.scale(L.sc, L.sc); ctx.translate(-W / 2, -L.baseY);
  // accent rule
  ctx.fillStyle = s.accent;
  ctx.fillRect(W / 2 - 90 * k * ease, H * 0.5 + 120 * k, 180 * k * ease, 6 * k);
  const studio = s.title || Settings.get('studio_name') || Settings.get('artist_name') || 'InkForge';
  if (kind === 'intro') {
    ctx.font = reelFont(s, 130 * k);
    textBlock(ctx, s, wrap(ctx, studio, W * 0.84), W / 2, H * 0.44, 130 * k, s.color);
    if (s.handle) textBlock(ctx, s, [s.handle], W / 2, H * 0.5 + 200 * k, 52 * k, s.accent);
  } else {
    ctx.font = reelFont(s, 150 * k);
    textBlock(ctx, s, wrap(ctx, s.outroText || 'Book now', W * 0.84), W / 2, H * 0.42, 150 * k, s.color);
    textBlock(ctx, s, [s.handle || studio], W / 2, H * 0.5 + 200 * k, 56 * k, s.accent);
  }
  ctx.restore();
}

/* ---------- Movable layers: caption, stickers, card text ----------
   Positions are normalised: x, y = centre as a fraction of width/height; s = scale (1 = default size).
   Layout functions return the on-canvas box { cx, cy, w, h } used for drawing and for hit-testing. */
function cardLayout(s, kind, W, H) {
  const k = Math.min(W, H) / 1080, pos = s[kind + 'Pos'];
  // Natural group: title centred near baseY, handle below; box spans both.
  // Natural extent (unscaled): from the top of the first title line to the handle line, or to the
  // accent rule when the intro has no handle. baseY is the middle of that, the group's anchor.
  const intro = kind === 'intro', px = (intro ? 130 : 150) * k;
  const top = (intro ? H * 0.44 : H * 0.42) - px * 0.6;
  const bottom = intro && !s.handle ? H * 0.5 + 126 * k : H * 0.5 + 200 * k + 32 * k;
  const baseY = (top + bottom) / 2, sc = pos?.s || 1;
  return { cx: (pos?.x ?? 0.5) * W, cy: (pos?.y ?? baseY / H) * H, sc, baseY, w: W * 0.84 * sc, h: (bottom - top) * sc };
}
function capLayout(ctx, s, c, W, H) {
  const k = Math.min(W, H) / 1080, sc = c.cap?.s || 1, px = (REEL_CAP_PX[s.capSize] || 78) * k * sc;
  ctx.font = reelFont(s, px, 700, c.capFont);
  const lines = wrap(ctx, c.caption, W * 0.84);
  const w = Math.max(...lines.map(l => ctx.measureText(l).width)), h = lines.length * px * 1.12;
  // Default spot from Style › Text, kept clear of social app buttons (top ~12%, bottom ~22%).
  const def = s.captionPos === 'top' ? H * 0.15 + (lines.length - 1) * px * 0.56
    : s.captionPos === 'middle' ? H * 0.5 : H * 0.74 - (lines.length - 1) * px * 0.56;
  return { cx: (c.cap?.x ?? 0.5) * W, cy: c.cap ? c.cap.y * H : def, w, h, px, lines };
}
/* A sticker's picture, rebuilt from its file when the draft came back from undo or a saved reel (the Image itself
   is never saved). */
function reelStkImg(st) {
  if (st.img instanceof Image) return st.img;
  const img = new Image(); st.img = img;
  let again = false;
  const go = (u) => { if (!u) return; img.onload = () => { if (!R.playing) reelRender(); };
    /* A link that no longer works (let go elsewhere): forget it and read the file again, once. */
    img.onerror = () => { if (again || !st.ref) return; again = true; const old = Media.urls.get(st.ref); if (old) Media.urls.delete(st.ref); Media.url(st.ref).then(go); };
    img.src = u; st.url = u; };
  if (st.ref) Media.url(st.ref).then(go); else go(st.url);
  return img;
}
const _mctx = document.createElement('canvas').getContext('2d');
function stickerLayout(st, W, H) {
  if (st.text != null) return reelTextLayout(st, W, H);
  const img = reelStkImg(st), cr = st.crop, iw = (img.naturalWidth || 1) * (cr?.w || 1), ih = (img.naturalHeight || 1) * (cr?.h || 1);   /* a cropped one is the size of what's left */
  const w0 = Math.min(W, H) * 0.35 * st.s, w = w0 * (st.sx || 1), h = w0 * ih / iw * (st.sy || 1);
  return { cx: st.x * W, cy: st.y * H, w, h };
}
// Everything movable on the frame at R.t, topmost last. Used by the preview's drag handling.
function reelLayers(ctx, W, H) {
  const s = reelStyle(), { segs, total } = reelSegments();
  if (!segs.length) return { seg: null, list: [] };
  const seg = reelSegAt(segs, Math.min(R.t, total - 1e-3)), list = [];
  if (seg.kind === 'clip') {
    const c = seg.clip;
    if (c.caption) list.push({ id: 'cap', kind: 'cap', clip: c, box: capLayout(ctx, s, c, W, H) });
    const wm = wmLayout(s, W, H); if (wm) list.unshift({ id: 'wm', kind: 'wm', box: { cx: wm.cx, cy: wm.cy, w: wm.w, h: wm.h } });
  } else {
    const L = cardLayout(s, seg.kind, W, H);
    list.push({ id: 'card', kind: 'card', card: seg.kind, box: { cx: L.cx, cy: L.cy, w: L.w, h: L.h } });
  }
  const OV = R.ovl || [], holder = { stickers: OV };
  OV.forEach((st, i) => { if (R.t >= st.t0 && R.t < st.t1 && (st.text != null || reelStkImg(st).complete)) list.push({ id: 'stk' + i, kind: 'stk', i, clip: holder, box: stickerLayout(st, W, H) }); });
  return { seg, list };
}

/* The watermark's box. Old styles kept a corner (wmPos); that corner is the starting place until it is dragged. */
function wmLayout(s, W, H) {
  if (s.wmMode === 'off') return null;
  const k = Math.min(W, H) / 1080, m = 40 * k, sc = s.wmXY?.s || 1, logo = s.wmMode === 'logo' ? reelImg(reelLogoRef(s)) : null;
  let w, h;
  if (logo) { const f = Math.min(200 * k / logo.naturalWidth, 120 * k / logo.naturalHeight) * sc; w = logo.naturalWidth * f; h = logo.naturalHeight * f; }
  else if (s.handle) { _mctx.font = `600 ${34 * k * sc}px Inter, sans-serif`; w = _mctx.measureText(s.handle).width; h = 40 * k * sc; }
  else return null;
  const c = s.wmPos || 'br', right = c[1] !== 'l', top = c[0] === 't';
  const dx = right ? W - m - w / 2 : m + w / 2, dy = top ? H * 0.13 + h / 2 : H * 0.8 - h / 2;
  return { cx: s.wmXY ? s.wmXY.x * W : dx, cy: s.wmXY ? s.wmXY.y * H : dy, w, h, logo, sc };
}
function drawWatermark(ctx, s, W, H) {
  const L = wmLayout(s, W, H); if (!L) return;
  const k = Math.min(W, H) / 1080;
  ctx.save(); ctx.globalAlpha = s.wmOp; ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 9 * k;
  if (L.logo) ctx.drawImage(reelHQ(L.logo, L.w), L.cx - L.w / 2, L.cy - L.h / 2, L.w, L.h);
  else { ctx.font = `600 ${34 * k * L.sc}px Inter, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText(s.handle, L.cx, L.cy); }
  ctx.restore();
}

/* Effects that run on past their own clip's end carry over into the clips after it (not onto the cards): a clip gets
   its own effects plus any from the clips just before it still running, moved onto its own clock. */
function reelTfxCarry(seg) { const c = seg.clip, segs = reelSegments().segs, i = segs.findIndex(g => g.key === seg.key); if (i < 1) return c;
  const base = seg.start - (seg.pre || 0), extra = [];
  for (let j = i - 1; j >= 0 && segs[j].kind === 'clip'; j--) { const gp = segs[j], own = gp.dur + (gp.pre || 0);
    for (const e of gp.clip.tfx || []) { if (e.at + e.len <= own + 1e-6) continue; const at = gp.start - (gp.pre || 0) + e.at - base; if (at + e.len > 0) extra.push({ ...e, at }); } }
  return extra.length ? { ...c, tfx: [...(c.tfx || []), ...extra] } : c; }
// One segment as it looks `local` seconds in: the clip (with caption and watermark) or a card.
function drawSeg(ctx, s, W, H, seg, local) {
  local = Math.max(0, local + (seg.pre || 0));   /* a clip that bled in early is that much further along */
  const p = Math.min(1, local / (seg.dur + (seg.pre || 0)));
  if (seg.kind !== 'clip') return drawCard(ctx, s, W, H, p, seg.kind);
  const c = seg.clip;
  const cx = reelTfxCarry(seg);   /* its own timed effects and any running on from before */
  ctx.save(); reelFxPre(ctx, c, W, H, local); reelTfx(ctx, s, cx, W, H, local, 'pre'); drawMedia(ctx, c, W, H, p); ctx.restore();
  reelFxPost(ctx, s, c, W, H, local); reelTfx(ctx, s, cx, W, H, local, 'post');
  for (const st of c.stickers || []) reelStkDraw(ctx, s, st, W, H, local, seg.dur);
  if (c.caption) {
    const k = Math.min(W, H) / 1080, L = capLayout(ctx, s, c, W, H), an = R.dragging ? 'none' : c.capAnim || 'fade';
    const q = an === 'none' ? 1 : Math.min(1, local / (an === 'type' ? Math.max(0.4, c.caption.length * 0.05) : 0.35)), e = 1 - Math.pow(1 - q, 3);
    let y0 = L.cy - (L.lines.length - 1) * L.px * 0.56, sc = 1, a = 1, upto;
    if (an === 'fade') { a = q; y0 += (1 - q) * 20 * k; }
    else if (an === 'slide') { y0 += (1 - e) * 140 * k; a = q; }
    else if (an === 'pop') sc = q < 1 ? 0.4 + 0.75 * e - 0.15 * Math.sin(q * Math.PI) : 1;
    else if (an === 'bounce') { y0 -= Math.abs(Math.sin(q * Math.PI * 2.5)) * (1 - q) * 80 * k; a = Math.min(1, q * 3); }
    else if (an === 'type') upto = Math.floor(q * c.caption.length);
    const out = c.capOut && seg.dur - local < 0.3 ? Math.max(0, (seg.dur - local) / 0.3) : 1;   /* fades away at the end of the clip */
    ctx.save(); ctx.globalAlpha = a * out;
    if (sc !== 1) { ctx.translate(L.cx, L.cy); ctx.scale(sc, sc); ctx.translate(-L.cx, -L.cy); }
    textBlock(ctx, s, L.lines, L.cx, y0, L.px, c.capColor || s.color, 'center', { font: c.capFont, look: c.capLook, upto });
    ctx.restore();
  }
  drawWatermark(ctx, s, W, H);
}

/* The reel's opening and closing transitions (R.trans['@start'] and R.trans['@end'], { type, dur }): how the very
   first frame arrives and the last one leaves, even with a single clip. [key, label, what it does]. */
const REEL_EDGE = [['none', 'None', 'Starts and ends straight on the picture'], ['fade', 'Fade', 'From and to black'], ['fadew', 'Fade white', 'From and to white'],
  ['zoomin', 'Zoom in', 'Comes in from big, goes out growing'], ['zoomout', 'Zoom out', 'Comes in from small, goes out shrinking away'], ['spin', 'Spin', 'Spins in and out'],
  ['slidel', 'Slide left', 'Slides in from the right, out to the left'], ['slider', 'Slide right', 'Slides in from the left, out to the right'], ['slideu', 'Slide up', 'Rises in from below, out the top'],
  ['drop', 'Drop', 'Drops in from the top with a bounce'], ['blur', 'Blur', 'Out of focus to sharp'], ['pixel', 'Pixels', 'Big pixels resolving'], ['iris', 'Circle', 'Opens and closes in a circle'],
  ['heart', 'Heart', 'Opens and closes in a heart'], ['doors', 'Doors', 'Opens from the middle'], ['wipe', 'Wipe', 'Wipes across'], ['flash', 'Flash', 'A white flash'], ['glitch', 'Glitch', 'Glitches in and out'],
  ['tv', 'Old TV', 'Opens from a line like an old TV, closes back to it']];
const REEL_EDGE_ICON = { none: '|', fade: '◐', fadew: '○', zoomin: '⤢', zoomout: '⤡', spin: '↻', slidel: '⇠', slider: '⇢', slideu: '⇡', drop: '⇣', blur: '◌', pixel: '▦', iris: '◯', heart: '♥', doors: '⇔', wipe: '▧', flash: '✦', glitch: '▤', tv: '▭' };
const reelEdge = (k) => { const e = (R.trans || {})[k]; return e && e.type && e.type !== 'none' ? { type: e.type, dur: e.dur || 0.8 } : null; };
function reelDraw(ctx, W, H, t) {
  const { total } = reelSegments(), A = reelEdge('@start'), B = reelEdge('@end');
  let e = null, v = 1; if (A && t < A.dur) { e = A; v = t / A.dur; } else if (B && total - t < B.dur) { e = B; v = Math.max(0, total - t) / B.dur; }
  if (!e) return reelDrawCore(ctx, W, H, t);
  const q = 1 - Math.pow(1 - Math.max(0, Math.min(1, v)), 3), K = e.type, k = Math.min(W, H) / 1080;   /* q: how far in (0 = gone, 1 = fully there) */
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);   /* whatever the moving picture uncovers is black */
  ctx.save();
  const zoom = (z) => { ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2); };
  if (K === 'zoomin') zoom(1 + 0.6 * (1 - q)); else if (K === 'zoomout') zoom(0.35 + 0.65 * q);
  else if (K === 'spin') { ctx.translate(W / 2, H / 2); ctx.rotate((1 - q) * Math.PI * (e === A ? -1 : 1)); ctx.scale(0.2 + 0.8 * q, 0.2 + 0.8 * q); ctx.translate(-W / 2, -H / 2); }
  else if (K === 'slidel' || K === 'slider') ctx.translate((K === 'slidel' ? 1 : -1) * (e === A ? 1 : -1) * W * (1 - q), 0);
  else if (K === 'slideu') ctx.translate(0, (e === A ? 1 : -1) * H * (1 - q));
  else if (K === 'drop') { const b = v >= 1 ? 1 : 1 - Math.abs(Math.cos(v * Math.PI * 1.5)) * (1 - v); ctx.translate(0, -(1 - b) * H * (e === A ? 1 : -1)); }
  reelDrawCore(ctx, W, H, t); ctx.restore();
  const cv = ctx.canvas, CW = cv.width, CH = cv.height;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  const over = (col, al) => { ctx.globalAlpha = Math.max(0, Math.min(1, al)); ctx.fillStyle = col; ctx.fillRect(0, 0, CW, CH); ctx.globalAlpha = 1; };
  if (K === 'fade' || K === 'zoomin' || K === 'zoomout') over('#000', (1 - q) * (K === 'fade' ? 1 : 0.7));
  else if (K === 'fadew' || K === 'flash') over('#fff', K === 'flash' ? Math.sin((1 - q) * Math.PI / 2) : 1 - q);
  else if (K === 'blur') { const A2 = tfxSnap(ctx), b1 = tfxSoft(A2, 1 + (1 - q) * 22, 'eb1'), b2 = tfxSoft(b1, 2, 'eb2'); ctx.drawImage(b2, 0, 0, CW, CH); over('#000', (1 - q) * 0.5); }
  else if (K === 'pixel') { if (q < 0.98) { const A2 = tfxSnap(ctx), b = tfxSoft(A2, 2 + (1 - q) * 70, 'epx'); ctx.imageSmoothingEnabled = false; ctx.drawImage(b, 0, 0, CW, CH); ctx.imageSmoothingEnabled = true; } over('#000', (1 - q) * 0.6); }
  else if (K === 'glitch') { const f = Math.floor(t * 30); if (q < 0.97) { const A2 = tfxSnap(ctx); for (let i = 0; i < 8; i++) { const y = reelRnd(f + i) * CH, h = (10 + reelRnd(f + i * 7) * 90) * k * CW / W, dx = (reelRnd(f + i * 3) - 0.5) * 260 * k * (1 - q) * CW / W; ctx.drawImage(A2, 0, y, CW, h, dx, y, CW, h); } } over('#000', (1 - q) * 0.8); }
  else if (['iris', 'heart', 'doors', 'wipe', 'tv'].includes(K) && q < 1) {   /* black everywhere but the opening */
    ctx.beginPath(); ctx.rect(0, 0, CW, CH);
    if (K === 'iris') { ctx.moveTo(CW / 2 + Math.hypot(CW, CH) / 2 * q, CH / 2); ctx.arc(CW / 2, CH / 2, Math.hypot(CW, CH) / 2 * q, 0, Math.PI * 2, true); }
    else if (K === 'heart') { const R2 = CH * 1.15 * q, cx = CW / 2, cy = CH / 2 - R2 * 0.15; ctx.moveTo(cx, cy + R2 * 0.7); ctx.bezierCurveTo(cx - R2, cy, cx - R2 * 0.55, cy - R2 * 0.6, cx, cy - R2 * 0.2); ctx.bezierCurveTo(cx + R2 * 0.55, cy - R2 * 0.6, cx + R2, cy, cx, cy + R2 * 0.7); }
    else if (K === 'doors') { const w = CW * q; ctx.moveTo(CW / 2 - w / 2, 0); ctx.lineTo(CW / 2 - w / 2, CH); ctx.lineTo(CW / 2 + w / 2, CH); ctx.lineTo(CW / 2 + w / 2, 0); ctx.closePath(); }
    else if (K === 'wipe') { const w = CW * q, x0 = e === A ? 0 : CW - w; ctx.moveTo(x0, 0); ctx.lineTo(x0, CH); ctx.lineTo(x0 + w, CH); ctx.lineTo(x0 + w, 0); ctx.closePath(); }
    else { const hh = Math.max(2, CH * Math.max(0, (q - 0.35) / 0.65)), ww = CW * Math.min(1, q / 0.35); ctx.moveTo((CW - ww) / 2, (CH - hh) / 2); ctx.lineTo((CW - ww) / 2, (CH + hh) / 2); ctx.lineTo((CW + ww) / 2, (CH + hh) / 2); ctx.lineTo((CW + ww) / 2, (CH - hh) / 2); ctx.closePath(); }
    ctx.fillStyle = '#000'; ctx.fill('evenodd'); }
  ctx.restore();
}
function reelDrawCore(ctx, W, H, t) {
  const s = reelStyle(), { segs, total } = reelSegments();
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';   /* the default is low, which blurs and jags scaled pictures */
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  if (!segs.length) return;
  const seg = reelSegAt(segs, Math.min(t, total - 1e-3));
  const local = Math.max(0, t - seg.start);
  const i = segs.indexOf(seg), prev = segs[i - 1], next = segs[i + 1], left = seg.dur - local;
  // Each boundary has its own transition: tIn (prev -> seg) and tOut (seg -> next).
  const tIn = prev && reelTrans(s, seg), tOut = next && reelTrans(s, next);
  // Never longer than half of either neighbouring segment, so short clips still show.
  const T = (o, tr) => Math.max(0.05, Math.min(tr.dur, seg.dur / 2, o.dur / 2));
  // Wipe and slide show the next segment coming in over the last moments of this one,
  // from the chosen side. (dx, dy) points from where the new clip starts towards the centre.
  if (tOut && REEL_OVER.includes(tOut.type) && left < T(next, tOut)) {
    const q = 1 - Math.pow(left / T(next, tOut), 2), lin = 1 - left / T(next, tOut);
    const d = trVariant(tOut), dx = d === 'left' ? 1 : d === 'right' ? -1 : 0, dy = d === 'top' ? 1 : d === 'bottom' ? -1 : 0;
    if (tOut.type === 'dissolve') {
      drawSeg(ctx, s, W, H, seg, local);
      ctx.save(); ctx.globalAlpha = lin; drawSeg(ctx, s, W, H, next, -left); ctx.restore(); reelProgress(ctx, s, W, H, t); return;
    }
    if (tOut.type === 'iris' || tOut.type === 'heart' || tOut.type === 'doors') {
      drawSeg(ctx, s, W, H, seg, local);
      ctx.save(); ctx.beginPath();
      if (tOut.type === 'iris') ctx.arc(W / 2, H / 2, Math.hypot(W, H) / 2 * q, 0, 7);
      else if (tOut.type === 'doors') { if (d === 'top' || d === 'bottom') ctx.rect(0, H / 2 * (1 - q), W, H * q); else ctx.rect(W / 2 * (1 - q), 0, W * q, H); }
      else { const r = H * 1.1 * q, cx = W / 2, cy = H / 2 - r * 0.15;   /* a heart opening from the middle */
        ctx.moveTo(cx, cy + r * 0.7); ctx.bezierCurveTo(cx + r, cy, cx + r * 0.55, cy - r * 0.6, cx, cy - r * 0.2); ctx.bezierCurveTo(cx - r * 0.55, cy - r * 0.6, cx - r, cy, cx, cy + r * 0.7); }
      ctx.clip(); drawSeg(ctx, s, W, H, next, -left); ctx.restore(); reelProgress(ctx, s, W, H, t); return;
    }
    if (tOut.type === 'whip') {   /* a fast blurred pan */
      const blur = Math.sin(lin * Math.PI) * 26 * Math.min(W, H) / 1080, ddx = d === 'right' ? -1 : 1;
      ctx.save(); if (canFilter) ctx.filter = `blur(${blur}px)`;
      ctx.translate(ddx * W * q, 0); drawSeg(ctx, s, W, H, seg, local); ctx.translate(-ddx * W, 0); drawSeg(ctx, s, W, H, next, -left); ctx.restore(); reelProgress(ctx, s, W, H, t); return;
    }
    if (tOut.type === 'slide') {
      ctx.save(); ctx.translate(dx * W * q, dy * H * q); drawSeg(ctx, s, W, H, seg, local); ctx.restore();
      ctx.save(); ctx.translate(-dx * W * (1 - q), -dy * H * (1 - q)); drawSeg(ctx, s, W, H, next, -left); ctx.restore();
    } else {
      drawSeg(ctx, s, W, H, seg, local);
      const k = Math.min(W, H) / 1080;
      // Revealed area grows from the chosen edge; a thin accent line rides the edge.
      const r = dx > 0 ? [0, 0, W * q, H] : dx < 0 ? [W * (1 - q), 0, W * q, H] : dy > 0 ? [0, 0, W, H * q] : [0, H * (1 - q), W, H * q];
      ctx.save(); ctx.beginPath(); ctx.rect(...r); ctx.clip(); drawSeg(ctx, s, W, H, next, -left); ctx.restore();
      ctx.fillStyle = s.accent;
      if (dx) ctx.fillRect((dx > 0 ? W * q : W * (1 - q)) - 3 * k, 0, 6 * k, H);
      else ctx.fillRect(0, (dy > 0 ? H * q : H * (1 - q)) - 3 * k, W, 6 * k);
    }
    reelProgress(ctx, s, W, H, t);
    return;
  }
  // Dip-style transitions ramp in after the boundary before this segment and out before the next.
  // Each side uses its own boundary's type, so a fade-in can follow a flash-out.
  const amt = { fade: 0, flash: 0, zoom: 0, spin: 0, blur: 0, glitch: 0 }, vr = {};
  const dip = (tr, a) => { if (a > amt[tr.type]) { amt[tr.type] = a; vr[tr.type] = trVariant(tr); } };
  if (tIn && REEL_DIPS.includes(tIn.type) && local < T(prev, tIn)) dip(tIn, 1 - local / T(prev, tIn));
  if (tOut && REEL_DIPS.includes(tOut.type) && left < T(next, tOut)) dip(tOut, 1 - left / T(next, tOut));
  ctx.save();
  if (amt.zoom) {
    // In: punch towards the viewer. Out: the frame shrinks away into black.
    const z = vr.zoom === 'out' ? 1 - amt.zoom * 0.22 : 1 + amt.zoom * 0.18;
    ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2);
  }
  if (amt.spin) { const sd = vr.spin === 'left' ? -1 : 1, z = 1 + amt.spin * 0.6; ctx.translate(W / 2, H / 2); ctx.rotate(sd * amt.spin * Math.PI * 0.5); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2); }
  if (amt.blur && canFilter) ctx.filter = `blur(${amt.blur * 30 * Math.min(W, H) / 1080}px)`;
  drawSeg(ctx, s, W, H, seg, local);
  ctx.restore();
  if (amt.glitch > 0.05) {
    const k = Math.min(W, H) / 1080, f = Math.floor(t * 30);
    for (let i = 0; i < 8; i++) { const y = reelRnd(f + i) * H, h = (8 + reelRnd(f + i * 7) * 90) * k, dx = (reelRnd(f + i * 3) - 0.5) * 200 * k * amt.glitch;
      ctx.drawImage(ctx.canvas, 0, y * ctx.canvas.height / H, ctx.canvas.width, h * ctx.canvas.height / H, dx, y, W, h); }
    ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = amt.glitch * 0.5; ctx.fillStyle = '#ff0050'; ctx.fillRect(0, reelRnd(f) * H, W, 30 * k); ctx.fillStyle = '#00e0ff'; ctx.fillRect(0, reelRnd(f + 1) * H, W, 20 * k); ctx.restore();
  }
  reelProgress(ctx, s, W, H, t);
  if (amt.fade) { ctx.fillStyle = vr.fade === 'white' ? `rgba(255,255,255,${amt.fade})` : `rgba(0,0,0,${amt.fade})`; ctx.fillRect(0, 0, W, H); }
  if (amt.flash) {
    ctx.save(); ctx.globalAlpha = amt.flash * 0.85;
    ctx.fillStyle = vr.flash === 'accent' ? s.accent : '#fff'; ctx.fillRect(0, 0, W, H); ctx.restore();
  }
}

/* Sticker entrances (st.anim) and looping effects (st.fx: float, pulse, spin, wiggle, shadow, glow), opacity st.op,
   turn st.rot (degrees). Entrances take 0.5 s from the start of the clip, or from st.at seconds in. */
const REEL_STK_ANIMS = [['none', 'None'], ['fade', 'Fade'], ['pop', 'Pop'], ['zoom', 'Zoom'], ['slide', 'Slide up'], ['drop', 'Drop'], ['spin', 'Spin'], ['bounce', 'Bounce'], ['type', 'Typewriter']];
/* Directions for entrances (st.adir) and moving effects (st.spinDir, st.floatDir): [value, label]. */
const REEL_STK_DIRS = { slide: [['up', '↑'], ['down', '↓'], ['left', '←'], ['right', '→']], drop: [['top', 'From top'], ['bottom', 'From bottom'], ['left', 'From left'], ['right', 'From right']],
  spin: [['cw', '↻'], ['ccw', '↺']], zoom: [['in', 'From big'], ['out', 'From small']] };
const REEL_STK_FX = [['float', 'Float'], ['pulse', 'Pulse'], ['spin', 'Spin'], ['wiggle', 'Wiggle'], ['shadow', 'Shadow'], ['glow', 'Glow']];
function reelStkDraw(ctx, s, st, W, H, local, dur) {
  const img = st.text == null ? reelStkImg(st) : null;
  if (img && (!img.complete || !img.naturalWidth)) return;
  if (st.tfx?.length && !reelStkDraw.inner) {   /* its effects: moves about its own middle; looks kept inside its own shape */
    const cv = ctx.canvas, off = tfxBuf('stk', cv.width, cv.height), o = off.getContext('2d'), b0 = stickerLayout(st, W, H), fake = { tfx: st.tfx.map(e => ({ ...e, at: 0, len: Math.max(0.3, dur || 3) })) };   /* over the sticker's own time on screen */
    o.setTransform(1, 0, 0, 1, 0, 0); o.globalAlpha = 1; o.globalCompositeOperation = 'source-over'; o.clearRect(0, 0, off.width, off.height); o.setTransform(ctx.getTransform());
    o.save(); reelTfx(o, s, fake, W, H, local, 'pre', b0.cx, b0.cy); reelStkDraw.inner = true; try { reelStkDraw(o, s, st, W, H, local, dur); } finally { reelStkDraw.inner = false; } o.restore();
    const keep = st.tfx.some(e => !['blur', 'glow', 'ghost', 'pixel'].includes(e.k)), m = keep ? tfxBuf('stkm', cv.width, cv.height) : null;
    if (m) { const mg = m.getContext('2d'); mg.setTransform(1, 0, 0, 1, 0, 0); mg.clearRect(0, 0, m.width, m.height); mg.drawImage(off, 0, 0); }
    reelTfx(o, s, fake, W, H, local, 'post');
    if (m) { o.save(); o.setTransform(1, 0, 0, 1, 0, 0); o.globalCompositeOperation = 'destination-in'; o.drawImage(m, 0, 0); o.restore(); }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(off, 0, 0); ctx.restore(); return; }
  const b = stickerLayout(st, W, H), k = Math.min(W, H) / 1080, an = R.dragging || (!R.playing && R.layer && R.layer === 'stk' + (R.ovl || []).indexOf(st)) ? 'none' : st.anim || 'none', fx = st.fx || [];   /* the sticker being edited shows settled while paused or dragged, so it never changes size on the way; playing shows its motion */
  const lt = local - (st.at || 0); if (lt < 0 && an !== 'none') return;
  const ad = st.animDur || 0.5, tl = String(st.text || '').length, span = an === 'type' ? Math.max(0.4, tl * 0.05) * ad / 0.5 : ad;   /* animDur: how long it takes to appear */
  let q = an === 'none' ? 1 : Math.min(1, lt / span);
  if (st.exit && an !== 'none') q = Math.min(q, Math.max(0, (dur - local) / span));   /* the same entrance played backwards to leave */
  const e = 1 - Math.pow(1 - q, 3), dir = st.adir;
  let a = st.op ?? 1, sc = 1, rot = (st.rot || 0) * Math.PI / 180, dx = 0, dy = 0, upto;
  if (an === 'type') upto = Math.floor(q * tl);
  if (st.out && dur - local < 0.3) a *= Math.max(0, (dur - local) / 0.3);   /* fades away at the end of the clip */
  if (an === 'fade') a *= q; else if (an === 'pop') sc = q < 1 ? 0.3 + 0.85 * e - 0.15 * Math.sin(q * Math.PI) : 1;
  else if (an === 'zoom') { sc = dir === 'out' ? 0.15 + 0.85 * e : 2.4 - 1.4 * e; a *= q; }
  else if (an === 'slide') { const m = (1 - e) * 220 * k; if (dir === 'down') dy = -m; else if (dir === 'left') dx = m; else if (dir === 'right') dx = -m; else dy = m; a *= q; }
  else if (an === 'drop') { if (dir === 'bottom') dy = (1 - e) * H * 0.6; else if (dir === 'left') dx = -(1 - e) * W * 0.6; else if (dir === 'right') dx = (1 - e) * W * 0.6; else dy = -(1 - e) * H * 0.6; }
  else if (an === 'spin') { rot += (dir === 'ccw' ? -1 : 1) * (1 - e) * Math.PI * 2; sc = e; }
  else if (an === 'bounce') { dy = -Math.abs(Math.sin(q * Math.PI * 2.5)) * (1 - q) * 120 * k; a *= Math.min(1, q * 3); }
  const lf = local * (st.fxSpeed || 1);   /* fxSpeed: how fast the effects move */
  if (fx.includes('float')) { const f = Math.sin(lf * 2.2 + st.x * 9) * 12 * k; if (st.floatDir === 'x') dx += f; else dy += f; }
  if (fx.includes('pulse')) sc *= 1 + 0.06 * Math.sin(lf * Math.PI * 3);
  if (fx.includes('spin')) rot += (st.spinDir === 'ccw' ? -1 : 1) * lf * Math.PI;
  if (fx.includes('wiggle')) rot += Math.sin(lf * 9) * 0.12;
  ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, a));
  ctx.translate(b.cx + dx, b.cy + dy); ctx.rotate(rot); ctx.scale(sc, sc);
  if (fx.includes('shadow')) { ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 24 * k; ctx.shadowOffsetY = 8 * k; }
  if (fx.includes('glow')) { ctx.shadowColor = s.accent; ctx.shadowBlur = 36 * k; }
  if (st.flip) ctx.scale(-1, 1);
  if (st.text != null) reelTextDraw(ctx, s, st, b, upto, local);
  else { const cr = st.crop;
    if (st.cropShape === 'circle') { ctx.beginPath(); ctx.ellipse(0, 0, b.w / 2, b.h / 2, 0, 0, Math.PI * 2); ctx.clip(); }   /* cut to a circle (an oval when it's not square) */
    if (cr) { const src = reelHQ(img, b.w * sc / cr.w), SW = src.naturalWidth || src.width, SH = src.naturalHeight || src.height;   /* just the cropped part, from a copy sized for it */
      ctx.drawImage(src, cr.x * SW, cr.y * SH, cr.w * SW, cr.h * SH, -b.w / 2, -b.h / 2, b.w, b.h); }
    else ctx.drawImage(reelHQ(img, b.w * sc), -b.w / 2, -b.h / 2, b.w, b.h); }
  ctx.restore();
}
/* The selected sticker's handles in canvas pixels: 4 corners (size), 4 sides (stretch, pictures only) and the
   turn knob above. Each has local unit offsets (ux, uy) used to read a drag back in the sticker's own frame. */
function reelHandles(b, st, k) {
  const a = (st.rot || 0) * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a), hw = b.w / 2 + 4 * k, hh = b.h / 2 + 4 * k, out = [];
  const at = (lx, ly, kind, ux, uy) => out.push({ kind, ux, uy, x: b.cx + lx * cs - ly * sn, y: b.cy + lx * sn + ly * cs });
  for (const [ux, uy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) at(ux * hw, uy * hh, 'corner', ux, uy);
  if (st.text == null) for (const [ux, uy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) at(ux * hw, uy * hh, 'side', ux, uy);
  else if (st.box) for (const ux of [1, -1]) at(ux * hw, 0, 'side', ux, 0);   /* a paragraph frame: sides set its width */
  at(0, -hh - 30 * k, 'rot', 0, -1);
  return out;
}
/* ---------- Text layers ----------
   Heading: one block, as wide as its words. Paragraph (st.box): a frame st.bw of the frame's width that wraps.
   Options: bold (st.bold, default on), italic (st.ital), align (st.align), line spacing (st.lh), letter spacing (st.ls, in
   em), padding for boxed looks (st.pad, in em), outline colour and width (st.oc, st.ow), and a shape (st.shape: arc, circle,
   wave, rise, with st.amt). */
const REEL_TXT_SHAPES = [['none', 'Straight'], ['arc', 'Arc'], ['circle', 'Circle'], ['wave', 'Wave'], ['rise', 'Rise'], ['bulge', 'Bulge']];
const reelTxtFont = (st, px) => { const f = reelFont(reelStyle(), px, st.bold === false ? 400 : 700, st.font); return st.ital ? 'italic ' + f : f; };
function reelTxtWrap(ctx, text, maxW) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    if (!para) { out.push(''); continue; }
    let cur = '';
    for (const w of para.split(/\s+/)) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t; }
    out.push(cur);
  }
  return out.length ? out : [''];
}
function reelTextLayout(st, W, H) {
  const k = Math.min(W, H) / 1080, px = 72 * k * (st.s || 1), lh = px * (st.lh || 1.12), ls = (st.ls || 0) * px;
  _mctx.font = reelTxtFont(st, px); if ('letterSpacing' in _mctx) _mctx.letterSpacing = ls + 'px'; if ('wordSpacing' in _mctx) _mctx.wordSpacing = (st.wsp || 0) * px + 'px';   /* st.wsp: extra space between words, in em */
  const boxed = st.look === 'box' || st.look === 'abox', pad = boxed ? (st.pad ?? 0.28) * px : 0;
  const lines = st.box ? reelTxtWrap(_mctx, st.text, Math.max(40 * k, (st.bw || 0.7) * W - pad * 2)) : String(st.text || ' ').split('\n');
  const widths = lines.map(l => _mctx.measureText(l).width);
  let w = st.box ? (st.bw || 0.7) * W : Math.max(20 * k, ...widths) + pad * 2 + px * 0.3, h = lines.length * lh + pad * 2 + px * 0.2;
  const sh = st.shape || 'none', amt = st.amt ?? 50;
  if (sh === 'circle') { const r = Math.max(...widths) / (2 * Math.PI) + px * 0.6; w = h = 2 * r + px * 1.4; }
  else if (sh === 'arc') h += Math.abs(amt) / 100 * w * 0.35;
  else if (sh === 'wave') h += Math.abs(amt) / 100 * px * 1.2;
  else if (sh === 'rise' || sh === 'bulge') h += Math.abs(amt) / 100 * px * 0.8;
  if ('letterSpacing' in _mctx) _mctx.letterSpacing = '0px'; if ('wordSpacing' in _mctx) _mctx.wordSpacing = '0px';
  return { cx: st.x * W, cy: st.y * H, w, h, px, lh, ls, pad, lines, widths, k };
}
// One letter of shaped text, with the layer's look.
function reelTxtGlyph(ctx, s, st, ch, x, y, rot, sy, color, px) {
  ctx.save(); ctx.translate(x, y); if (rot) ctx.rotate(rot); if (sy && sy !== 1) ctx.scale(1, sy);
  const look = st.look || 'outline';
  if (look === 'outline') { ctx.lineWidth = px * (st.ow ?? 0.14); ctx.strokeStyle = st.oc || 'rgba(0,0,0,.75)'; ctx.strokeText(ch, 0, 0); }
  else if (look === 'shadow') { ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = px * 0.25; ctx.shadowOffsetY = px * 0.06; }
  else if (look === 'neon') { ctx.shadowColor = s.accent; ctx.shadowBlur = px * 0.5; }
  ctx.fillStyle = color; ctx.fillText(ch, 0, 0); ctx.restore();
}
function reelTextDraw(ctx, s, st, L, upto, local = 0) {
  const { px, lh, ls, pad, lines, widths } = L, color = st.color || s.color, look = st.look || 'outline', sh = st.shape || 'none', amt = st.amt ?? 50;
  ctx.font = reelTxtFont(st, px); ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const al = st.align || 'center', boxed = look === 'box' || look === 'abox';
  let left = upto ?? Infinity;
  const y0 = -(lines.length - 1) * lh / 2;
  // straight text: whole lines (fast, kerning kept)
  if (sh === 'none') {
    if ('letterSpacing' in ctx) ctx.letterSpacing = ls + 'px'; if ('wordSpacing' in ctx) ctx.wordSpacing = (st.wsp || 0) * px + 'px';
    const innerW = L.w - pad * 2 - (st.box ? 0 : px * 0.3), xa = al === 'left' ? -innerW / 2 : al === 'right' ? innerW / 2 : 0;
    ctx.textAlign = al;
    lines.forEach((ln0, i) => {
      const ln = left >= ln0.length ? ln0 : ln0.slice(0, Math.max(0, left)); left -= ln0.length + 1; if (!ln) return;
      const y = y0 + i * lh;
      if (boxed) { const w = widths[i], bx = al === 'left' ? xa : al === 'right' ? xa - w : -w / 2;
        ctx.save(); ctx.fillStyle = look === 'abox' ? s.accent : 'rgba(0,0,0,.72)'; ctx.beginPath(); const r = [bx - pad, y - lh / 2 - pad * 0.15, w + pad * 2, lh + pad * 0.3];
        ctx.roundRect ? ctx.roundRect(...r, px * 0.2) : ctx.rect(...r); ctx.fill(); ctx.restore(); }
      ctx.save();
      if (look === 'outline') { ctx.lineWidth = px * (st.ow ?? 0.14); ctx.strokeStyle = st.oc || 'rgba(0,0,0,.75)'; ctx.strokeText(ln, xa, y); }
      else if (look === 'shadow') { ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = px * 0.25; ctx.shadowOffsetY = px * 0.06; }
      else if (look === 'neon') { ctx.shadowColor = s.accent; ctx.shadowBlur = px * 0.5; ctx.fillStyle = color; ctx.fillText(ln, xa, y); ctx.shadowBlur = px * 0.2; }
      ctx.fillStyle = look === 'abox' ? '#0b0d0e' : color; ctx.fillText(ln, xa, y); ctx.restore();
    });
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'; if ('wordSpacing' in ctx) ctx.wordSpacing = '0px';
    return;
  }
  // shaped text: letter by letter
  ctx.textAlign = 'center';
  const fill = look === 'abox' ? s.accent : color;
  lines.forEach((ln0, li) => {
    const chars = [...ln0], ws = chars.map(c => ctx.measureText(c).width + ls + (c === ' ' ? (st.wsp || 0) * px : 0)), tw = ws.reduce((a, b) => a + b, 0) - ls, yL = y0 + li * lh;
    let x = -tw / 2;
    if (sh === 'arc' || sh === 'circle') {
      const A = sh === 'circle' ? Math.PI * 2 * 0.999 : Math.max(0.01, Math.abs(amt) / 100 * Math.PI * 1.6), up = sh === 'circle' || amt >= 0;
      const r = (sh === 'circle' ? tw / A + px * 0.25 : tw / A), dir = up ? 1 : -1, cy = yL + dir * r;
      chars.forEach((c, i) => { if (left-- <= 0) return; const mid = x + ws[i] / 2 - ls / 2; x += ws[i];
        const th = mid / r; reelTxtGlyph(ctx, s, st, c, Math.sin(th) * r, cy - dir * Math.cos(th) * r, dir * th, 1, fill, px); });
    } else {
      chars.forEach((c, i) => { if (left-- <= 0) return; const mid = x + ws[i] / 2 - ls / 2; x += ws[i]; const f = tw ? (mid + tw / 2) / tw : 0.5;
        let dy = 0, rot = 0, sy = 1;
        if (sh === 'wave') { const ph = st.waveMove ? local * 4 : 0; dy = Math.sin(f * Math.PI * 2 * 1.5 + ph) * amt / 100 * px * 0.6; rot = Math.cos(f * Math.PI * 3 + ph) * amt / 100 * 0.25; }
        else if (sh === 'rise') { dy = -(f - 0.5) * amt / 100 * px * 0.8; sy = 1 + (f - 0.5) * amt / 100 * 0.8; }
        else if (sh === 'bulge') { const b = Math.sin(f * Math.PI); sy = 1 + b * amt / 100 * 0.7; }
        reelTxtGlyph(ctx, s, st, c, mid, yL + dy, rot, sy, fill, px); });
    }
    left--;
  });
}
// A thin bar along the top filling as the reel plays (Style › Brand › Progress bar).
function reelProgress(ctx, s, W, H, t) {
  for (const o of R.ovl || []) if (t >= o.t0 && t < o.t1) reelStkDraw(ctx, s, o, W, H, t - o.t0, o.t1 - o.t0);   /* text and stickers sit on top */
  if (!s.progress) return; const { total } = reelSegments(); if (!total) return;
  const k = Math.min(W, H) / 1080; ctx.save(); ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(0, 0, W, 8 * k);
  ctx.fillStyle = s.accent; ctx.fillRect(0, 0, W * Math.min(1, t / total), 8 * k); ctx.restore();
}
// Editing aids on the preview only (never recorded): selection box, resize handle, snap guides.
/* Several stickers and texts picked together (R.multi: their indices): the box round them all, from each one's turned
   corners, with handles: corners size the lot, the knob turns it. */
function reelGroupBox(list) { const M = list.filter(o => o.kind === 'stk' && R.multi?.has(o.i)); if (M.length < 2) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const o of M) { const st = o.clip.stickers[o.i], a = (st.rot || 0) * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a), b = o.box;
    for (const [ux, uy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const lx = ux * b.w / 2, ly = uy * b.h / 2, x = b.cx + lx * cs - ly * sn, y = b.cy + lx * sn + ly * cs;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } }
  return { M, x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }; }
function reelGroupHandles(g, k) { const p = 6 * k; return [...[[g.x0 - p, g.y0 - p], [g.x1 + p, g.y0 - p], [g.x1 + p, g.y1 + p], [g.x0 - p, g.y1 + p]].map(([x, y]) => ({ kind: 'gscale', x, y })), { kind: 'grot', x: g.cx, y: g.y0 - p - 30 * k }]; }
function reelDrawOverlay(ctx, W, H) {
  if (R.recording || R.watching) return;
  if (R.multi?.size > 1) { const { list } = reelLayers(ctx, W, H), g = reelGroupBox(list); if (!g) return; const k = Math.max(Math.min(W, H) / 540, R.pxk || 0);
    ctx.save(); ctx.strokeStyle = '#1fb5a8'; ctx.lineWidth = 1.2 * k; ctx.setLineDash([4 * k, 4 * k]);
    for (const o of g.M) { const st = o.clip.stickers[o.i], b = o.box; ctx.save(); ctx.translate(b.cx, b.cy); ctx.rotate((st.rot || 0) * Math.PI / 180); ctx.strokeRect(-b.w / 2 - 3 * k, -b.h / 2 - 3 * k, b.w + 6 * k, b.h + 6 * k); ctx.restore(); }
    ctx.setLineDash([]); ctx.lineWidth = 2 * k; ctx.strokeStyle = '#f0c75e'; ctx.strokeRect(g.x0 - 6 * k, g.y0 - 6 * k, g.x1 - g.x0 + 12 * k, g.y1 - g.y0 + 12 * k);
    ctx.beginPath(); ctx.moveTo(g.cx, g.y0 - 6 * k); ctx.lineTo(g.cx, g.y0 - 36 * k); ctx.stroke();
    for (const h of reelGroupHandles(g, k)) { ctx.beginPath(); ctx.fillStyle = h.kind === 'grot' ? '#f0c75e' : '#fff'; ctx.strokeStyle = '#c99a2e'; ctx.lineWidth = 1.5 * k;
      if (h.kind === 'grot') ctx.arc(h.x, h.y, 7 * k, 0, 7); else ctx.rect(h.x - 5 * k, h.y - 5 * k, 10 * k, 10 * k); ctx.fill(); ctx.stroke(); }
    ctx.restore(); return; }
  if (!R.layer) return;
  const { list } = reelLayers(ctx, W, H), o = list.find(x => x.id === R.layer);
  if (!o) return;
  const b = o.box, k = Math.max(Math.min(W, H) / 540, R.pxk || 0);   /* handles keep their size on screen, however small the preview */
  if (o.kind === 'stk') {   /* turned box with the design studio's handles */
    const st = o.clip.stickers[o.i], hs = reelHandles(b, st, k);
    ctx.save(); ctx.translate(b.cx, b.cy); ctx.rotate((st.rot || 0) * Math.PI / 180);
    ctx.strokeStyle = '#1fb5a8'; ctx.lineWidth = 1.5 * k; ctx.setLineDash([6 * k, 4 * k]); ctx.strokeRect(-b.w / 2 - 4 * k, -b.h / 2 - 4 * k, b.w + 8 * k, b.h + 8 * k); ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(0, -b.h / 2 - 4 * k); ctx.lineTo(0, -b.h / 2 - 34 * k); ctx.stroke(); ctx.restore();
    for (const h of hs) { ctx.beginPath(); ctx.fillStyle = h.kind === 'rot' ? '#f0c75e' : '#fff'; ctx.strokeStyle = '#1fb5a8'; ctx.lineWidth = 1.5 * k;
      if (h.kind === 'rot') ctx.arc(h.x, h.y, 7 * k, 0, 7); else ctx.rect(h.x - 5 * k, h.y - 5 * k, 10 * k, 10 * k); ctx.fill(); ctx.stroke(); }
    ctx.save(); ctx.strokeStyle = '#f0c75e'; ctx.lineWidth = 1.5 * k;
    for (const g of R.guides || []) { ctx.beginPath(); if (g.x != null) { ctx.moveTo(g.x, 0); ctx.lineTo(g.x, H); } else { ctx.moveTo(0, g.y); ctx.lineTo(W, g.y); } ctx.stroke(); }
    ctx.restore(); return;
  }
  ctx.save();
  ctx.strokeStyle = '#1fb5a8'; ctx.lineWidth = 2 * k; ctx.setLineDash([6 * k, 4 * k]);
  ctx.strokeRect(b.cx - b.w / 2 - 6 * k, b.cy - b.h / 2 - 6 * k, b.w + 12 * k, b.h + 12 * k);
  ctx.setLineDash([]);
  ctx.fillStyle = '#1fb5a8'; ctx.strokeStyle = '#fff';
  ctx.beginPath(); ctx.arc(b.cx + b.w / 2 + 6 * k, b.cy + b.h / 2 + 6 * k, 11 * k, 0, 7); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = '#f0c75e'; ctx.lineWidth = 1.5 * k;
  for (const g of R.guides || []) {
    ctx.beginPath();
    if (g.x != null) { ctx.moveTo(g.x, 0); ctx.lineTo(g.x, H); } else { ctx.moveTo(0, g.y); ctx.lineTo(W, g.y); }
    ctx.stroke();
  }
  ctx.restore();
}

/* ---------- Video sync ---------- */
function reelSyncVideos(t, playing) {
  const { segs } = reelSegments();
  const seg = reelSegAt(segs, t);
  const nextSeg = segs[segs.indexOf(seg) + 1];
  const activeEl = seg?.kind === 'clip' ? seg.clip.el : null;
  for (const c of R.clips) {
    if (c.type !== 'video') continue;
    const active = seg && seg.kind === 'clip' && seg.clip === c;
    if (!active) {
      if (c.el === activeEl) continue;   // split/duplicated clips share one video element
      const pre = nextSeg?.clip === c ? nextSeg.pre || 0 : 0, into = pre ? t - (nextSeg.start - pre) : -1;
      if (into >= 0) {   /* bleeding in: it plays under the transition */
        c.el.playbackRate = Math.max(0.0625, Math.min(16, clipRateAt(c, into))); const w = clipSrcAt(c, into);
        if (playing) { if (Math.abs(c.el.currentTime - w) > 0.3) c.el.currentTime = w; if (c.el.paused) c.el.play().catch(() => {}); }
        else { if (!c.el.paused) c.el.pause(); if (Math.abs(c.el.currentTime - w) > 0.04) c.el.currentTime = w; }
        if (c.gain) c.gain.gain.value = c.mute ? 0 : (c.vol ?? 1); continue;
      }
      if (!c.el.paused) c.el.pause();
      // Park the upcoming clip on its first frame so wipe/slide transitions show it.
      if (nextSeg?.clip === c && Math.abs(c.el.currentTime - c.inP) > 0.1) c.el.currentTime = c.inP;
      continue;
    }
    const lt = t - seg.start + (seg.pre || 0);
    c.el.playbackRate = Math.max(0.0625, Math.min(16, clipRateAt(c, lt)));
    const want = clipSrcAt(c, lt);
    if (playing) {
      if (Math.abs(c.el.currentTime - want) > 0.3) c.el.currentTime = want;
      if (c.el.paused) c.el.play().catch(() => {});
    } else {
      if (!c.el.paused) c.el.pause();
      if (Math.abs(c.el.currentTime - want) > 0.04) c.el.currentTime = want;
    }
    if (c.gain) c.gain.gain.value = c.mute ? 0 : (c.vol ?? 1);
  }
}

/* ---------- Audio ---------- */
function reelAudio() {
  if (R.actx) { if (R.actx.state === 'suspended') R.actx.resume(); return R.actx; }
  R.actx = new (window.AudioContext || window.webkitAudioContext)();
  R.master = R.actx.createGain();
  R.master.connect(R.actx.destination);
  for (const c of R.clips) reelHookClipAudio(c);
  return R.actx;
}
function reelHookClipAudio(c) {
  if (!R.actx || c.type !== 'video' || c.gain) return;
  try {
    const src = R.actx.createMediaElementSource(c.el);
    c.gain = R.actx.createGain(); c.gain.gain.value = c.mute ? 0 : (c.vol ?? 1);
    src.connect(c.gain).connect(R.master);
  } catch (e) { console.warn('Clip audio unavailable', e); }
}
/* Sound: every track on its own row and time (R.aud). Each plays from t0 for len seconds, from off seconds into the
   file, with its own fade in and out, so two overlapping tracks cross-fade. */
/* How long a track really plays: to its own end, or the reel's if that comes first. A track left running past the
   end (the reel was made shorter after it went on) used to have its fade-out after the reel stopped, so it cut off. */
const reelAudLen = (a, total) => Math.max(0.05, Math.min(a.len, total - (a.t0 || 0)));
/* Ducking: music on row 1 dips under a voiceover (row 2) and under a video clip's own sound, then comes back up.
   The stretches to dip under, in reel time, joined where they almost touch (so it doesn't bob up for a moment). */
const reelDuckOn = (a) => a.row !== 1 && a.duck !== false;   /* row 1 music: on unless switched off */
function reelDuckWins(segs, total) { const W = [];
  for (const a of R.aud || []) if (a.row === 1 && a.buffer && a.t0 < total) W.push([a.t0, a.t0 + reelAudLen(a, total)]);
  for (const g of segs) if (g.kind === 'clip' && g.clip.type === 'video' && !g.clip.mute && (g.clip.vol ?? 1) > 0) W.push([g.start - (g.pre || 0), g.start + g.dur]);
  W.sort((p, q) => p[0] - q[0]); const M = []; for (const w of W) { const l = M[M.length - 1]; if (l && w[0] <= l[1] + 0.4) l[1] = Math.max(l[1], w[1]); else M.push([...w]); } return M; }
/* The dips on a gain: down over 0.25 s into each stretch, back up over 0.35 s after it. base: the context's time at
   reel time 0; from: the reel time it starts playing from (part-way through a dip starts at that level). */
function reelDuckSched(p, base, from, wins, lvl) { const DN = 0.25, UP = 0.35, T = (t) => base + t;
  const at = (t) => { for (const [a, b] of wins) { if (t >= a - DN && t < a) return 1 - (1 - lvl) * (t - (a - DN)) / DN; if (t >= a && t <= b) return lvl; if (t > b && t < b + UP) return lvl + (1 - lvl) * (t - b) / UP; } return 1; };
  p.setValueAtTime(at(from), T(from));
  for (const [a, b] of wins) { if (b + UP <= from) continue;
    if (a - DN > from) { p.setValueAtTime(1, T(a - DN)); p.linearRampToValueAtTime(lvl, T(a)); } else if (a > from) p.linearRampToValueAtTime(lvl, T(a));
    if (b > from) p.setValueAtTime(lvl, T(b)); p.linearRampToValueAtTime(1, T(b + UP)); } }
function reelMusicStart(t) {
  reelMusicStop();
  if (!R.actx) return;
  const now = R.actx.currentTime, { segs, total } = reelSegments(), wins = reelDuckWins(segs, total);
  for (const a of R.aud || []) {
    const len = reelAudLen(a, total);
    if (!a.buffer || t >= a.t0 + len) continue;
    const into = Math.max(0, t - a.t0), S = now + (a.t0 - t), fi = Math.min(a.fadeIn || 0, len / 2), fo = Math.min(a.fadeOut ?? 1, len / 2), v = a.vol ?? 0.8;
    const env = (x) => v * Math.min(1, fi ? x / fi : 1, fo ? (len - x) / fo : 1);
    const n = R.actx.createBufferSource(), g = R.actx.createGain(), rate = a.rate || 1; n.buffer = a.buffer; n.playbackRate.value = rate;
    if (reelDuckOn(a) && wins.length) { const dg = R.actx.createGain(); n.connect(g).connect(dg).connect(R.master); reelDuckSched(dg.gain, now - t, t, wins, a.duckLvl ?? 0.3); } else n.connect(g).connect(R.master);
    g.gain.setValueAtTime(Math.max(0, env(into)), Math.max(now, S));
    if (fi && S + fi > now) g.gain.linearRampToValueAtTime(v, S + fi);
    if (fo) { if (S + len - fo > now) g.gain.setValueAtTime(fi && S + fi > S + len - fo ? env(len - fo) : v, Math.max(now, S + len - fo)); g.gain.linearRampToValueAtTime(0, S + len); }
    const off = Math.min(a.buffer.duration - 0.01, (a.off || 0) + into * rate);   /* sped up: the song moves faster than the reel */
    n.start(Math.max(now, S), off, Math.max(0.01, (len - into) * rate)); R.audNodes.push(n);
  }
}
function reelMusicStop() { for (const n of R.audNodes || []) { try { n.stop(); } catch {} } R.audNodes = []; }

/* ---------- Playback ---------- */
function reelCanvas() { return document.getElementById('reel-cv'); }
function reelRender() {
  const cv = reelCanvas(); if (!cv) return;
  reelDraw(cv.getContext('2d'), cv.width, cv.height, R.t);
  if (!R.playing) reelDrawOverlay(cv.getContext('2d'), cv.width, cv.height);
  const { total } = reelSegments();
  const sc = document.getElementById('reel-scrub'), tm = document.getElementById('reel-time');
  if (sc && !R.scrubbing) { sc.max = total || 0; sc.value = R.t; }
  if (tm) tm.textContent = `${R.t.toFixed(1)} / ${total.toFixed(1)}s`;
  if (typeof reelTlHead === 'function') reelTlHead();
  if (typeof reelSelBar === 'function') reelSelBar();   /* the selection's own bar follows it */
}
function reelPlay() {
  const { total } = reelSegments();
  if (!total) return;
  reelAudio();
  if (R.t >= total - 0.05) R.t = 0;
  R.playing = true; R.t0 = performance.now() - R.t * 1000;
  reelMusicStart(R.t);
  const tick = () => {
    if (!R.playing) return;
    R.t = (performance.now() - R.t0) / 1000;
    if (R.t >= total) { R.t = total; reelPause(); if (R.onEnd) R.onEnd(); return; }
    reelSyncVideos(R.t, true);
    reelRender();
    R.raf = requestAnimationFrame(tick);
  };
  R.raf = requestAnimationFrame(tick);
  reelPlayBtn();
}
function reelPause() {
  R.playing = false; cancelAnimationFrame(R.raf);
  reelMusicStop(); reelSyncVideos(R.t, false); reelRender(); reelPlayBtn();
}
function reelPlayBtn() {
  const b = document.getElementById('reel-play'); if (!b) return;
  b.innerHTML = R.playing ? '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>';
}

/* A clip copy (split or duplicate) gets its own video element on the same file, so both can show their own frame at
   once: a transition between two halves of a split shows each one correctly. */
function reelOwnVideo(c) {
  if (c.type !== 'video') return c;
  const v = document.createElement('video'); v.src = c.url; v.muted = false; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
  v.addEventListener('seeked', () => { if (!R.playing) reelRender(); });
  c.el = v; delete c.gain; reelHookClipAudio(c); return c;
}

/* ---------- Adding clips ---------- */
async function reelAddFile(file, keep = true) {
  const url = URL.createObjectURL(file);
  const c = { id: ++R.seq, name: file.name, url, motion: 'in', fit: 'cover', caption: '', mute: true, filter: 'none', speed: 1, rot: 0, flip: false };
  if (file.type.startsWith('video')) {
    const v = document.createElement('video');
    v.src = url; v.muted = false; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('Unsupported video')); });
    if (!isFinite(v.duration)) {   // some recordings (e.g. WebM) don't state their length: seek past the end to find it
      await new Promise(res => { v.ondurationchange = () => { if (isFinite(v.duration)) res(); }; v.currentTime = 1e7; setTimeout(res, 3000); });
      v.ondurationchange = null; v.currentTime = 0; await new Promise(res => { v.onseeked = res; setTimeout(res, 1000); }); v.onseeked = null;
      if (!isFinite(v.duration)) throw new Error('Could not read the video’s length');
    }
    Object.assign(c, { type: 'video', el: v, w: v.videoWidth, h: v.videoHeight, srcDur: v.duration, inP: 0, outP: Math.min(v.duration, 5), motion: 'none' });
    v.addEventListener('seeked', () => { if (!R.playing) reelRender(); });
    reelHookClipAudio(c);
    // Small still for the timeline (the first frame, tiled along the clip's length).
    try {
      const tc = document.createElement('canvas'); tc.height = 96; tc.width = Math.round(96 * c.w / c.h) || 54;
      tc.getContext('2d').drawImage(v, 0, 0, tc.width, tc.height); c.thumb = tc.toDataURL('image/jpeg', 0.7);
    } catch {}
  } else {
    const img = new Image(); img.src = url; await img.decode();
    Object.assign(c, { type: 'image', el: img, w: img.naturalWidth, h: img.naturalHeight, dur: 2.5, thumb: reelMini(img, img.naturalWidth, img.naturalHeight) });   /* the timeline's still: small, never the full photo */
  }
  R.clips.push(c);
  if (keep && typeof reelKeep === 'function') reelKeep(c, file);   // copied into the media folder, so the reel can be opened again
  return c;
}

/* Swaps a clip's picture or video for another file, keeping everything else: its length, look, filters, frame,
   motion, transition and every sticker over it. It gets a new id (so undo can bring the old media back), and its
   transition moves with it. A video shorter than the clip's length makes the clip shorter. */
const REEL_MEDIA_KEYS = ['id', 'name', 'url', 'type', 'el', 'w', 'h', 'thumb', 'srcDur', 'inP', 'outP', 'ref', 'gain', 'dur'];
async function reelReplaceClip(c, file) {
  const i = R.clips.indexOf(c); if (i < 0) return null;
  const len = clipDur(c), nc = await reelAddFile(file, false); R.clips.splice(R.clips.indexOf(nc), 1);
  const out = {};
  for (const [k, v] of Object.entries(c)) if (!REEL_MEDIA_KEYS.includes(k) && k[0] !== '_' && !(c.type === 'blank' && k === 'bg')) out[k] = v;
  for (const k of REEL_MEDIA_KEYS) if (nc[k] !== undefined) out[k] = nc[k];
  if (out.type === 'video' && reelCurved(c)) { out.curve = c.curve.map(p => ({ s: p.s - c.inP, y: p.y })); out.inP = 0; out.outP = Math.min(nc.srcDur, c.outP - c.inP); }   /* the same ramp from the new video's start */
  else if (out.type === 'video') { out.inP = 0; out.outP = Math.min(nc.srcDur, len * (out.speed || 1)); delete out.curve; }
  else { out.dur = len; delete out.speed; delete out.curve; }
  if (R.trans[c.id]) { R.trans[out.id] = R.trans[c.id]; delete R.trans[c.id]; }
  if (c.type === 'video' && !c.el.paused) c.el.pause();
  R.clips[i] = out;
  if (typeof reelKeep === 'function') reelKeep(out, file);
  return out;
}

/* ---------- Export, frame by frame ----------
   Every frame is drawn on its own at an exact 1/fps step and handed to the browser's video encoder with its own
   timestamp, so heavy effects take longer to export but never stutter. Sound is mixed offline the same way, and both
   are packed into an MP4 here (reelMp4). Browsers without WebCodecs fall back to the live recording. */
const REEL_FPS = 30;
const reelBytes = (d) => (ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d)).slice();
async function reelExport(opts = {}) {
  const f = await reelRenderFile();
  const out = f === 'live' ? await reelExportLive() : f === 'cancel' ? (toast('Export cancelled.'), null) : f ? reelExportReady(f) : null;
  if (opts.pf && out instanceof File && typeof reelToPortfolio === 'function') reelToPortfolio(out, RS.name);   /* Export › Also add to portfolio */
  return out;
}
async function reelRenderFile(title = 'Exporting reel') {
  if (!R.clips.length) { toast('Add at least one photo or video.'); return null; }
  if (!window.VideoEncoder || !window.VideoFrame) return 'live';
  const s = reelStyle(), [, , , w0, h0] = reelSize(R.ar), q = s.quality === '1080' ? 1 : 2 / 3,
    W = Math.round(w0 * q / 2) * 2, H = Math.round(h0 * q / 2) * 2, fps = REEL_FPS, bitrate = s.quality === '1080' ? 16e6 : 9e6;
  let vcfg = null;
  for (const codec of ['avc1.640033', 'avc1.4d0033', 'avc1.42e033', 'avc1.640028']) {
    const c = { codec, width: W, height: H, bitrate, framerate: fps, avc: { format: 'avc' } };
    try { if ((await VideoEncoder.isConfigSupported(c)).supported) { vcfg = c; break; } } catch {}
  }
  if (!vcfg) return 'live';
  const { segs, total } = reelSegments(), n = Math.max(1, Math.round(total * fps)), cv = reelCanvas(), ctx = cv.getContext('2d');
  await Promise.all([s.font, ...R.clips.map(c => c.capFont).filter(Boolean)].map(k => reelFontLoad(k).then(() => document.fonts.load(reelFont(s, 40, 700, k))).catch(() => {})));
  reelPause();
  const overlay = document.createElement('div');
  overlay.id = 'reel-rec';
  overlay.innerHTML = `<div class="card"><h2>${esc(title)}</h2><p class="muted" id="reel-rec-msg">Mixing the sound…</p>
    <div class="meter"><i id="reel-prog" style="width:0"></i></div><button class="btn" id="reel-cancel" style="margin-top:14px">Cancel</button></div>`;
  document.body.appendChild(overlay);
  R.cancel = false; document.getElementById('reel-cancel').onclick = () => { R.cancel = true; };
  const msg = (m) => { const e = document.getElementById('reel-rec-msg'); if (e) e.textContent = m; };
  let audio = null, err = null;
  try { audio = await reelExportAudio(segs, total); } catch (e) { console.warn('Export sound', e); audio = 'fail'; }
  if (audio === 'fail') { overlay.remove(); return 'live'; }
  const vs = []; let vdesc = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => { const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d);
      if (meta?.decoderConfig?.description) vdesc = reelBytes(meta.decoderConfig.description);
      vs.push({ data: d, pts: chunk.timestamp, key: chunk.type === 'key' }); }, error: (e) => { err = e; } });
  enc.configure(vcfg);
  R.recording = true; R.playing = true;   /* playing: stickers show their motion, and late image loads don't redraw the preview into the frame */
  cv.width = W; cv.height = H;
  msg('Drawing frames… heavy effects take longer, but come out smooth.');
  await new Promise(r => setTimeout(r, 300));   /* let images settle */
  try {
    for (let i = 0; i < n && !R.cancel && !err; i++) {
      const t = Math.min(total - 1e-4, i / fps); R.t = t;
      await reelSeekVideos(segs, t);
      reelDraw(ctx, W, H, t);
      const f = new VideoFrame(cv, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
      enc.encode(f, { keyFrame: i % (fps * 2) === 0 }); f.close();
      while (enc.encodeQueueSize > 3) await new Promise(r => setTimeout(r, 4));
      if (i % 3 === 0) { const p = document.getElementById('reel-prog'); if (p) p.style.width = (i / n * 100) + '%'; await new Promise(r => setTimeout(r, 0)); }
    }
    if (!R.cancel && !err) { msg('Finishing…'); await enc.flush(); }
  } catch (e) { err = e; }
  try { enc.close(); } catch {}
  R.recording = false; R.playing = false;
  for (const c of R.clips) if (c.type === 'video') c.el.pause();
  overlay.remove();
  cv.width = PREVIEW_W; cv.height = PREVIEW_H; R.t = 0; reelRender();
  if (R.cancel) return 'cancel';
  if (err || !vs.length || !vdesc) { console.warn('Frame export failed', err); toast('Frame-by-frame export failed, recording it live instead.'); return 'live'; }
  const mp4 = reelMp4({ W, H, fps, samples: vs, desc: vdesc }, audio);
  return new File([mp4], `reel-${ymd(new Date())}.mp4`, { type: 'video/mp4' });
}
/* Puts each video clip on the exact frame for time t (the showing one, and the next one parked on its first frame for
   transitions that show it early), waiting until it is really there. */
async function reelSeekVideos(segs, t) {
  const seg = reelSegAt(segs, t), next = segs[segs.indexOf(seg) + 1], waits = [], done = new Set();
  for (const [sg, want] of [[seg, seg?.kind === 'clip' ? clipSrcAt(seg.clip, t - seg.start + (seg.pre || 0)) : 0], [next, next?.kind === 'clip' ? clipSrcAt(next.clip, Math.max(0, t - next.start + (next.pre || 0))) : 0]]) {
    const c = sg?.kind === 'clip' ? sg.clip : null;
    if (!c || c.type !== 'video' || done.has(c.el)) continue; done.add(c.el);
    if (!c.el.paused) c.el.pause();
    const w = Math.max(0, Math.min((c.el.duration || 1e9) - 0.001, want));
    if (Math.abs(c.el.currentTime - w) < 1e-4 && c.el.readyState >= 2) continue;
    waits.push(new Promise(res => { const tm = setTimeout(res, 3000); c.el.addEventListener('seeked', () => { clearTimeout(tm); res(); }, { once: true }); c.el.currentTime = w; }));
  }
  await Promise.all(waits);
}
/* The reel's sound mixed offline (music rows and the clips' own sound, with their volumes, speeds and fades), then
   encoded to AAC. null when the reel is silent; throws when it can't be done here (the live recording takes over). */
async function reelExportAudio(segs, total) {
  const rate = 48000, clipsWithSound = segs.filter(g => g.kind === 'clip' && g.clip.type === 'video' && !g.clip.mute && (g.clip.vol ?? 1) > 0);
  if (!(R.aud || []).some(a => a.buffer) && !clipsWithSound.length) return null;
  if (!window.AudioEncoder || !window.AudioData) throw new Error('no AudioEncoder');
  const acfg = { codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 2, bitrate: 192000 };
  if (!(await AudioEncoder.isConfigSupported(acfg)).supported) throw new Error('no AAC');
  const oc = new OfflineAudioContext(2, Math.ceil(total * rate), rate);
  for (const a of R.aud || []) {
    if (!a.buffer) continue;
    const len = reelAudLen(a, total); if (a.t0 >= total) continue;   /* ends with the reel, fading out inside it */
    const fi = Math.min(a.fadeIn || 0, len / 2), fo = Math.min(a.fadeOut ?? 1, len / 2), v = a.vol ?? 0.8, sp = a.rate || 1;
    const nd = oc.createBufferSource(), g = oc.createGain(); nd.buffer = a.buffer; nd.playbackRate.value = sp;
    const wins = reelDuckOn(a) ? reelDuckWins(segs, total) : []; if (wins.length) { const dg = oc.createGain(); nd.connect(g).connect(dg).connect(oc.destination); reelDuckSched(dg.gain, 0, 0, wins, a.duckLvl ?? 0.3); } else nd.connect(g).connect(oc.destination);   /* dips under voice and clip sound */
    g.gain.setValueAtTime(fi ? 0 : v, a.t0); if (fi) g.gain.linearRampToValueAtTime(v, a.t0 + fi);
    if (fo) { g.gain.setValueAtTime(v, a.t0 + len - fo); g.gain.linearRampToValueAtTime(0, a.t0 + len); }
    nd.start(a.t0, Math.min(a.buffer.duration - 0.01, a.off || 0), Math.max(0.01, len * sp));
  }
  for (const g0 of clipsWithSound) {
    const c = g0.clip;
    if (c._abuf === undefined) { try { c._abuf = await oc.decodeAudioData(await (await fetch(c.el.currentSrc || c.el.src)).arrayBuffer()); } catch { c._abuf = null; } }
    if (!c._abuf) continue;
    const nd = oc.createBufferSource(), g = oc.createGain(); nd.buffer = c._abuf; g.gain.value = c.vol ?? 1;
    const st0 = g0.start - (g0.pre || 0), full = g0.dur + (g0.pre || 0);   /* a clip that bleeds in sounds from when it starts showing */
    if (reelCurved(c)) { const n = Math.max(2, Math.ceil(full * 100)), rates = new Float32Array(n); for (let k = 0; k < n; k++) rates[k] = clipRateAt(c, k * full / (n - 1));   /* the ramp, as the sound's speed */
      nd.playbackRate.setValueCurveAtTime(rates, st0, full); } else nd.playbackRate.value = c.speed || 1;
    nd.connect(g).connect(oc.destination); nd.start(st0, Math.min(c._abuf.duration - 0.01, c.inP || 0), Math.max(0.01, c.outP - c.inP));
  }
  const buf = await oc.startRendering(), out = []; let desc = null, aerr = null;
  const enc = new AudioEncoder({ output: (chunk, meta) => { const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d); out.push({ data: d });
    if (meta?.decoderConfig?.description) desc = reelBytes(meta.decoderConfig.description); }, error: (e) => { aerr = e; } });
  enc.configure(acfg);
  const L = buf.getChannelData(0), Rc = buf.getChannelData(1), step = 4800;
  for (let i = 0; i < buf.length; i += step) {
    const m = Math.min(step, buf.length - i), pl = new Float32Array(m * 2); pl.set(L.subarray(i, i + m), 0); pl.set(Rc.subarray(i, i + m), m);
    const ad = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: m, numberOfChannels: 2, timestamp: Math.round(i * 1e6 / rate), data: pl });
    enc.encode(ad); ad.close();
  }
  await enc.flush(); enc.close();
  if (aerr || !out.length) throw aerr || new Error('no audio out');
  if (!desc) desc = new Uint8Array([0x11, 0x90]);   /* AAC-LC, 48 kHz, stereo */
  return { samples: out, desc, rate, ch: 2 };
}
/* A plain MP4 (ftyp, mdat, moov) from encoded H.264 frames (in decode order, with their presentation times) and AAC
   frames of 1024 samples each. */
function reelMp4(v, a) {
  const enc = new TextEncoder();
  const u32 = (x) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255], u16 = (x) => [(x >> 8) & 255, x & 255];
  const cat = (parts) => { let len = 0; for (const p of parts) len += p.length; const o = new Uint8Array(len); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; };
  const B = (x) => x instanceof Uint8Array ? x : new Uint8Array(x);
  const box = (type, ...parts) => { const body = cat(parts.map(B)); return cat([B(u32(body.length + 8)), enc.encode(type), body]); };
  const full = (type, ver, flags, ...parts) => box(type, [ver, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255], ...parts);
  const vts = v.fps * 1000, vdur = 1000, vn = v.samples.length, mts = 1000;
  const aN = a ? a.samples.length : 0, ats = a ? a.rate : 1;
  const vDurMs = Math.round(vn / v.fps * 1000), aDurMs = a ? Math.round(aN * 1024 / ats * 1000) : 0;
  const ftyp = box('ftyp', enc.encode('isom'), u32(0x200), enc.encode('isomiso2avc1mp41'));
  const mdatData = cat([...v.samples.map(s => s.data), ...(a ? a.samples.map(s => s.data) : [])]);
  const base = ftyp.length + 8; let off = base;
  const vOff = v.samples.map(s => { const o = off; off += s.data.length; return o; });
  const aOff = a ? a.samples.map(s => { const o = off; off += s.data.length; return o; }) : [];
  const matrix = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);
  const dinf = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)));
  const tbl = (sizes, offs) => [full('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1)), full('stsz', 0, 0, u32(0), u32(sizes.length), sizes.flatMap(u32)), full('stco', 0, 0, u32(offs.length), offs.flatMap(u32))];
  // presentation offsets, when the encoder reordered frames
  const pts = v.samples.map(s => Math.round(s.pts * vts / 1e6)), ctsOff = pts.map((p, i) => p - i * vdur), minC = Math.min(0, ...ctsOff), needC = ctsOff.some(x => x !== 0);
  const ctts = needC ? [full('ctts', 0, 0, u32(vn), ctsOff.flatMap(c => [...u32(1), ...u32(c - minC)]))] : [];
  const keys = v.samples.map((s, i) => s.key ? i + 1 : 0).filter(Boolean);
  const avc1 = box('avc1', new Array(6).fill(0), u16(1), new Array(16).fill(0), u16(v.W), u16(v.H), u32(0x480000), u32(0x480000), u32(0), u16(1), new Array(32).fill(0), u16(0x18), u16(0xffff), box('avcC', v.desc));
  const vtrak = box('trak',
    full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(vDurMs), new Array(8).fill(0), u16(0), u16(0), u16(0), u16(0), matrix, u32(v.W << 16), u32(v.H << 16)),
    box('mdia', full('mdhd', 0, 0, u32(0), u32(0), u32(vts), u32(vn * vdur), u16(0x55c4), u16(0)),
      full('hdlr', 0, 0, u32(0), enc.encode('vide'), new Array(12).fill(0), enc.encode('VideoHandler\0')),
      box('minf', full('vmhd', 0, 1, new Array(8).fill(0)), dinf,
        box('stbl', full('stsd', 0, 0, u32(1), avc1), full('stts', 0, 0, u32(1), u32(vn), u32(vdur)), ...ctts,
          full('stss', 0, 0, u32(keys.length), keys.flatMap(u32)), ...tbl(v.samples.map(s => s.data.length), vOff)))));
  let atrak = new Uint8Array(0);
  if (a) {
    const asc = Array.from(a.desc), dsi = [5, asc.length, ...asc], dcd = [4, 13 + dsi.length, 0x40, 0x15, 0, 0, 0, ...u32(192000), ...u32(192000), ...dsi], esd = [3, 3 + dcd.length + 3, ...u16(1), 0, ...dcd, 6, 1, 2];
    const mp4a = box('mp4a', new Array(6).fill(0), u16(1), new Array(8).fill(0), u16(a.ch), u16(16), u16(0), u16(0), u32(ats << 16), full('esds', 0, 0, esd));
    atrak = box('trak',
      full('tkhd', 0, 3, u32(0), u32(0), u32(2), u32(0), u32(aDurMs), new Array(8).fill(0), u16(0), u16(1), u16(0x100), u16(0), matrix, u32(0), u32(0)),
      box('mdia', full('mdhd', 0, 0, u32(0), u32(0), u32(ats), u32(aN * 1024), u16(0x55c4), u16(0)),
        full('hdlr', 0, 0, u32(0), enc.encode('soun'), new Array(12).fill(0), enc.encode('SoundHandler\0')),
        box('minf', full('smhd', 0, 0, u16(0), u16(0)), dinf,
          box('stbl', full('stsd', 0, 0, u32(1), mp4a), full('stts', 0, 0, u32(1), u32(aN), u32(1024)), ...tbl(a.samples.map(s => s.data.length), aOff)))));
  }
  const mvhd = full('mvhd', 0, 0, u32(0), u32(0), u32(mts), u32(Math.max(vDurMs, aDurMs)), u32(0x10000), u16(0x100), new Array(10).fill(0), matrix, new Array(24).fill(0), u32(a ? 3 : 2));
  const moov = box('moov', mvhd, vtrak, atrak);
  return new Blob([ftyp, B(u32(mdatData.length + 8)), enc.encode('mdat'), mdatData, moov], { type: 'video/mp4' });
}

/* ---------- Export ---------- */
function reelMime() {
  const opts = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return opts.find(m => window.MediaRecorder?.isTypeSupported?.(m)) || '';
}

async function reelExportLive() {
  const { total } = reelSegments();
  if (!R.clips.length) return toast('Add at least one photo or video.');
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return toast('This browser cannot record video.');
  const s = reelStyle(), cv = reelCanvas();
  await Promise.all([s.font, ...R.clips.map(c => c.capFont).filter(Boolean)].map(k => reelFontLoad(k).then(() => document.fonts.load(reelFont(s, 40, 700, k))).catch(() => {})));
  reelPause();
  const [, , , w0, h0] = reelSize(R.ar), q = s.quality === '1080' ? 1 : 2 / 3, W = Math.round(w0 * q / 2) * 2, H = Math.round(h0 * q / 2) * 2;
  cv.width = W; cv.height = H;
  reelAudio();
  R.recDest = R.actx.createMediaStreamDestination();
  R.master.connect(R.recDest);
  const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...R.recDest.stream.getAudioTracks()]);
  const mime = reelMime();
  const rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: s.quality === '1080' ? 16e6 : 9e6 });   /* fine detail (logos, line work) needs room */
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const overlay = document.createElement('div');
  overlay.id = 'reel-rec';
  overlay.innerHTML = `<div class="card"><h2>Recording reel</h2><p class="muted">Keep this screen open until it finishes (about ${Math.ceil(total)}s).</p>
    <div class="meter"><i id="reel-prog" style="width:0"></i></div><button class="btn" id="reel-cancel" style="margin-top:14px">Cancel</button></div>`;
  document.body.appendChild(overlay);
  R.recording = true; R.cancel = false;
  document.getElementById('reel-cancel').onclick = () => { R.cancel = true; reelPause(); rec.stop(); };
  const done = new Promise(res => rec.onstop = res);
  R.t = 0; reelSyncVideos(0, false);
  // Let first video frames seek before recording starts
  await new Promise(r => setTimeout(r, 300));
  rec.start(250);
  const prog = setInterval(() => { const p = document.getElementById('reel-prog'); if (p) p.style.width = Math.min(100, R.t / total * 100) + '%'; }, 200);
  R.onEnd = () => setTimeout(() => rec.state !== 'inactive' && rec.stop(), 150);
  reelPlay();
  await done;
  clearInterval(prog); R.onEnd = null; R.recording = false;
  R.master.disconnect(R.recDest); R.recDest = null;
  overlay.remove();
  cv.width = PREVIEW_W; cv.height = PREVIEW_H; R.t = 0; reelRender();
  if (R.cancel) return toast('Export cancelled.');
  const type = (mime || 'video/webm').split(';')[0];
  const file = new File([new Blob(chunks, { type })], `reel-${ymd(new Date())}.${type.includes('mp4') ? 'mp4' : 'webm'}`, { type });
  return reelExportReady(file);
}
function reelExportReady(file) {
  // Sharing needs a fresh tap: the one that started the export expired while recording, so ask for one.
  const download = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); };
  const ready = document.createElement('div');
  ready.id = 'reel-rec';
  ready.innerHTML = `<div class="card"><h2>Reel ready</h2><p class="muted">${fmtBytes(file.size)}</p>
    <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap"><button class="btn primary" id="reel-dl">Save to device</button><button class="btn" id="reel-save">Share</button><button class="btn" id="reel-close">Close</button></div></div>`;
  document.body.appendChild(ready);
  document.getElementById('reel-close').onclick = () => ready.remove();
  document.getElementById('reel-dl').onclick = () => { download(); ready.remove(); toast('Reel saved to Downloads.'); };
  document.getElementById('reel-save').onclick = async () => {
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'Reel' });
      else download();
      ready.remove(); toast('Reel shared.');
    } catch (e) {
      if (e.name === 'AbortError') return;
      download(); ready.remove(); toast('Reel downloaded.');
    }
  };
  return file;
}
