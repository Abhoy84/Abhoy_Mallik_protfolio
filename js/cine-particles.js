/* =========================================================
   cine-particles.js: the WebGL particles of the landing hero
   (driven by js/cinematic.js).

   1. Portrait sampling (Canvas 2D pixels; the arithmetic runs in
      a Web Worker so it never holds up the animation). The photo
      is shrunk, its plain background is removed (flood fill from
      the edges), and its brightness, edges and outline decide
      where each particle of the portrait sits and how bright it
      is. Bright areas get dense, large dots and dark areas
      sparse, small ones, like a halftone print.
   2. Simulation (vertex shader). Every particle is a pure
      function of a few clocks, so the intro can be paused,
      skipped or scrubbed without getting out of sync:
        release  seconds since the particles burst out of the
                 word and spread across the whole screen, where
                 each one floats off in its own direction
        gather   seconds since they started to rush from wherever
                 they are to their place in the portrait
        time     ambient clock: floating, twinkle, idle sway
      plus scatter (scroll) and the pointer (push + 3D tilt).

   window.createCineParticles(canvas, options) returns:
     ok, count, software
     ready              Promise: true once the portrait is sampled
     sample()           start sampling now (only needed with portrait.defer)
     spacing            dot pitch as a fraction of the photo height
     aspect             photo width / height (0 until it has loaded)
     setRelease(s)      below 0: nothing released yet
     setGather(s)       below 0: not gathering yet
     setScatter(x)      0..1, the portrait flies apart (scroll)
     setStars(a)        0..1, faint background stars
     setTime(s)
     setPointer(x, y, s)  pointer in -1..1 (y up) and strength 0..1
     setLayout(l)       { origin: {x, y, w, h}, portrait: {x, y, w, h} }
                        CSS px from the canvas top-left: the word the
                        particles burst from, and the photo's box
     setIntensity(a), resize(), render(), warmUp(), destroy()
   options: { portrait: { src, crown, chin, defer }, count, mobile }
   createCineParticles.GATHER_TIME: seconds from the start of the
   gather until the last particle is in place.
   ========================================================= */
(() => {
  'use strict';

  const TAU = Math.PI * 2;
  // The ambient clock wraps after this many seconds. Every ambient rate in the
  // shader is a whole multiple of 0.01 rad/s, so the wrap is seamless.
  const PERIOD = Math.PI * 200;
  // Gather: a particle starts after order * SPREAD and flies for MIN + EXTRA * order seconds
  const G = { spread: 0.3, min: 0.8, extra: 0.75 };
  const GATHER_TIME = G.spread + G.min + G.extra;

  const VERT = `
precision highp float;

attribute vec2 aCorner;   // quad corner (-1..1)
attribute vec4 aT;        // portrait: u, v (0..1, v down), brightness, gather order (0..1; < 0: background star)
attribute vec4 aF;        // rest position x, y (-1..1), depth (0..1), seed
attribute vec4 aM;        // drift angle, drift speed (0..1), seed, seed

uniform vec2 uView;       // drawing buffer size (device px)
uniform float uDpr;
uniform float uTime;
uniform float uRelease;
uniform float uGather;
uniform float uScatter;
uniform float uStars;
uniform float uIntensity;
uniform vec4 uRect;       // portrait centre (xy) and size (zw), device px from the canvas centre, y up
uniform vec4 uOrigin;     // word centre (xy) and half size (zw)
uniform float uDot;       // portrait dot pitch (device px)
uniform vec3 uPointer;    // x, y (-1..1, y up), strength

varying vec2 vLocal;      // position inside the sprite, in radii (x runs along the motion)
varying float vHalf;      // half streak length, in radii
varying vec3 vColor;

const float TAU = 6.2831853;
const float SHUTTER = 0.02;
const float G_SPREAD = ${G.spread.toFixed(3)};
const float G_MIN = ${G.min.toFixed(3)};
const float G_EXTRA = ${G.extra.toFixed(3)};

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }

// A released particle: it bursts out of the word, slows down at its spot on the
// screen and keeps floating in its own direction
vec2 freePos(float t) {
  vec2 start = uOrigin.xy + (vec2(aF.w, aM.z) * 2.0 - 1.0) * uOrigin.zw;
  vec2 p = mix(start, aF.xy * uView * 0.5, 1.0 - exp(-(2.4 + 1.8 * aM.w) * t));
  float depth = 0.45 + aF.z;
  p += vec2(cos(aM.x), sin(aM.x)) * (0.2 + aM.y) * uView.y * 0.035 * depth * min(t, 8.0);
  float r1 = 0.9 + floor(aM.w * 90.0) * 0.01, r2 = 0.7 + floor(aF.w * 90.0) * 0.01;
  p += vec2(sin(r1 * uTime + TAU * aF.w), cos(r2 * uTime + TAU * aM.z)) * uView.y * 0.006 * depth * min(t, 1.0);
  return p;
}

// Its place in the portrait. Brighter dots stand slightly forward, so the idle
// sway and the pointer tilt give the flat photo a little relief
vec2 targetPos() {
  vec3 q = vec3(vec2(aT.x - 0.5, 0.5 - aT.y) * uRect.zw, (aT.z - 0.4) * uRect.z * 0.07);
  float yaw = 0.035 * sin(0.23 * uTime) + uPointer.x * uPointer.z * 0.06;
  float pitch = 0.025 * sin(0.19 * uTime + 1.0) - uPointer.y * uPointer.z * 0.04;
  q.xz = rot(yaw) * q.xz;
  q.yz = rot(pitch) * q.yz;
  vec2 p = uRect.xy + q.xy / (1.0 - q.z / (2.2 * uRect.w));
  float r1 = 0.6 + floor(aM.w * 80.0) * 0.01, r2 = 0.5 + floor(aF.w * 80.0) * 0.01;
  return p + vec2(sin(r1 * uTime + TAU * aM.z), cos(r2 * uTime + TAU * aF.w)) * uDot * 0.18;
}

// linear progress of this particle's flight (0..1)
float gatherAt(float tg) {
  if (tg <= 0.0) return 0.0;
  return clamp((tg - aT.w * G_SPREAD) / (G_MIN + G_EXTRA * aT.w), 0.0, 1.0);
}

vec2 pos(float tr, float tg) {
  vec2 a = freePos(max(tr, 0.0));
  float x = gatherAt(tg);
  if (x <= 0.0) return a;
  // a sudden rush that slows down as it settles into place
  float g = 1.0 - pow(1.0 - x, 4.0);
  vec2 b = targetPos();
  vec2 d = b - a;
  // every path bends the same way (by a different amount), so the field swirls in
  return mix(a, b, g) + vec2(-d.y, d.x) * (0.12 + 0.3 * aM.w) * sin(3.1415927 * g) * (1.0 - g);
}

void main() {
  vLocal = aCorner; vHalf = 0.0; vColor = vec3(0.0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // culled unless set below
  if (uIntensity <= 0.0) return;

  vec2 c, u = vec2(1.0, 0.0), off = vec2(0.0);
  float r, b, h = 0.0, g = 0.0;

  if (aT.w < 0.0) {
    // faint background stars, with a little depth for the pointer parallax
    if (uStars <= 0.0) return;
    c = (aT.xy * 2.0 - 1.0) * uView * 0.5 * 1.04;
    c += vec2(sin(0.03 * uTime + TAU * aM.z), cos(0.02 * uTime + TAU * aF.w)) * uView.y * 0.01;
    c += uPointer.xy * uPointer.z * uView * 0.014 * (0.3 + aF.z);
    float tw = 0.5 + 0.5 * sin((0.4 + floor(aM.w * 150.0) * 0.01) * uTime + TAU * aM.z);
    b = aT.z * uStars * (0.45 + 0.55 * tw * tw);
    r = (0.6 + 0.9 * aF.z) * uDpr;
  } else {
    if (uRelease < 0.0) return;
    vec2 p0 = pos(uRelease, uGather);
    vec2 p1 = pos(uRelease - SHUTTER, uGather - SHUTTER);
    float x = gatherAt(uGather);
    g = 1.0 - pow(1.0 - x, 4.0);

    // dust: mostly dim, a few bright ones, hot right after the release
    float ign = smoothstep(0.0, 0.18, uRelease - 0.06 * fract(aF.w * 7.31 + aM.z * 3.17));
    float tw = 0.5 + 0.5 * sin((1.0 + floor(aM.z * 200.0) * 0.01) * uTime + TAU * aF.w);
    float dust = (0.2 + 0.8 * aM.y * aM.y) * ign * (1.0 + 1.6 * exp(-4.0 * uRelease)) * (0.6 + 0.4 * tw);
    // a dot lights up as it lands
    b = mix(dust, aT.z * 1.55, smoothstep(0.45, 1.0, x));
    // halftone: brighter dots of the portrait are bigger
    r = mix((0.6 + 1.1 * aF.z * aF.z) * uDpr, uDot * (0.3 + 0.26 * aT.z), g);

    // scroll: the portrait flies apart, up and away
    if (uScatter > 0.0) {
      vec2 dir = (p0 - uRect.xy) / uRect.zw + vec2(0.0, 0.6) + (vec2(aF.w, aM.z) - 0.5) * 0.8;
      off = dir / max(length(dir), 1e-3) * uScatter * uScatter * (0.25 + aM.y) * uView.y * 1.2;
      b *= 1.0 - smoothstep(0.4, 1.0, uScatter);
    }

    // motion streak between the positions now and one shutter earlier
    vec2 d = p0 - p1;
    float len = length(d);
    if (len > 1e-3) u = d / len;
    h = 0.5 * len;
    c = 0.5 * (p0 + p1);
  }

  // the pointer gently pushes nearby particles aside and lights them up; the finished portrait
  // only ripples a little, so the face never loses its shape
  vec2 dp = c + off - uPointer.xy * uView * 0.5;
  float rad = mix(0.085, 0.06, g) * uView.x;
  float near = exp(-dot(dp, dp) / (rad * rad)) * uPointer.z;
  off += dp / max(length(dp), 1.0) * near * mix(rad * 0.55, uDot * 1.2, g);
  b *= 1.0 + mix(0.8, 0.35, g) * near;
  c += off;

  // sub-pixel dots keep a stable size and get dimmer instead (no shimmer)
  float rMin = 0.9 * max(uDpr, 1.0);
  if (r < rMin) { b *= r / rMin; r = rMin; }
  b *= min(1.0, 2.0 * r / (r + h));   // a long streak spreads its light
  b *= uIntensity;
  if (b < 0.002) return;

  vec3 dustCol = mix(vec3(1.0), vec3(0.8, 0.87, 1.0), aM.w * 0.8);
  vec3 dotCol = mix(vec3(0.5, 0.6, 0.86), vec3(0.88, 0.94, 1.0), aT.z);
  vColor = mix(dustCol, dotCol, g) * b;

  vec2 p = c + u * (aCorner.x * (h + r)) + vec2(-u.y, u.x) * (aCorner.y * r);
  gl_Position = vec4(p / (uView * 0.5), 0.0, 1.0);
  vLocal = vec2(aCorner.x * (h + r) / r, aCorner.y);
  vHalf = h / r;
}
`;

  const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vLocal;
varying float vHalf;
varying vec3 vColor;

void main() {
  float dx = max(abs(vLocal.x) - vHalf, 0.0);
  float d = sqrt(min(dx * dx + vLocal.y * vLocal.y, 1.0));
  float a = 1.0 - smoothstep(0.35, 1.0, d);                        // a small round dot with a soft rim
  float along = clamp(vLocal.x / (vHalf + 1.0), -1.0, 1.0);        // -1 tail .. 1 head
  a *= mix(1.0, 0.55 + 0.45 * along, vHalf / (vHalf + 1.0));       // streaks: brightest at the head
  vec3 c = vColor * a;
  gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
}
`;

  /* ---------------- Portrait sampling (Canvas 2D) ----------------
     Everything the sampling needs lives in portraitKit(), so the same code runs in a Web
     Worker (its source text is handed to the worker) and, where workers cannot draw, here. */
  function portraitKit() {
    // Small seeded random generator: the field looks the same on every visit
    function random(seed) {
      let a = seed >>> 0;
      return () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    function smoothstep(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
    const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

    // Separable box blur (radius in px), run twice for a soft, roughly gaussian result
    function blur(src, w, h, radius) {
      const tmp = new Float32Array(src.length);
      const out = new Float32Array(src);
      const r = Math.max(1, Math.round(radius));
      for (let pass = 0; pass < 2; pass++) {
        for (let y = 0; y < h; y++) {
          const o = y * w;
          let acc = 0;
          for (let x = -r; x <= r; x++) acc += out[o + Math.min(w - 1, Math.max(0, x))];
          for (let x = 0; x < w; x++) {
            tmp[o + x] = acc / (2 * r + 1);
            acc += out[o + Math.min(w - 1, x + r + 1)] - out[o + Math.max(0, x - r)];
          }
        }
        for (let x = 0; x < w; x++) {
          let acc = 0;
          for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
          for (let y = 0; y < h; y++) {
            out[y * w + x] = acc / (2 * r + 1);
            acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
          }
        }
      }
      return out;
    }

    // Gradient magnitude (Sobel)
    function sobel(src, w, h) {
      const out = new Float32Array(src.length);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const a = src[i - w - 1], b = src[i - w], c = src[i - w + 1];
          const d = src[i - 1], f = src[i + 1];
          const g = src[i + w - 1], k = src[i + w], l = src[i + w + 1];
          const gx = (c + 2 * f + l) - (a + 2 * d + g);
          const gy = (g + 2 * k + l) - (a + 2 * b + c);
          out[i] = Math.sqrt(gx * gx + gy * gy);
        }
      }
      return out;
    }

    // Value below which the given fraction of the selected pixels lie (a histogram, no sorting)
    function percentile(values, use, q) {
      let max = 0, count = 0;
      for (let i = 0; i < values.length; i++) if (use[i]) { count++; if (values[i] > max) max = values[i]; }
      if (!count || max <= 0) return 0;
      const BINS = 2048, hist = new Uint32Array(BINS), k = (BINS - 1) / max;
      for (let i = 0; i < values.length; i++) if (use[i]) hist[Math.round(values[i] * k)]++;
      for (let b = 0, acc = 0; b < BINS; b++) { acc += hist[b]; if (acc >= q * count) return b / k; }
      return max;
    }

    /* Turns the photo's pixels (RGBA, AW x AH) into exactly n particle targets: Float32Array
       of [u, v, brightness, gather order] per particle, plus the dot pitch (photo heights). */
    function sample(px, AW, AH, n, frame) {
      const N = AW * AH;
      const lum = new Float32Array(N);
      for (let i = 0; i < N; i++) lum[i] = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;

      // 1. Background: estimate its colour along the top and upper sides, then flood fill
      //    from the edges through everything close to it. What is left is the person.
      const ring = [];
      for (let x = 0; x < AW; x++) ring.push(x);
      for (let y = 1; y < AH * 0.55; y++) ring.push(y * AW, y * AW + AW - 1);
      const med = (k) => { const v = ring.map((i) => px[i * 4 + k]).sort((a, b) => a - b); return v[v.length >> 1]; };
      const bgR = med(0), bgG = med(1), bgB = med(2);
      const tol = 0.15 * 255;
      const isBg = (i) => {
        const dr = px[i * 4] - bgR, dg = px[i * 4 + 1] - bgG, db = px[i * 4 + 2] - bgB;
        return dr * dr + dg * dg + db * db < 3 * tol * tol;
      };
      const bg = new Uint8Array(N);
      const queue = new Int32Array(N);
      let qh = 0, qt = 0;
      const seed = (i) => { if (!bg[i] && isBg(i)) { bg[i] = 1; queue[qt++] = i; } };
      for (let x = 0; x < AW; x++) { seed(x); seed((AH - 1) * AW + x); }
      for (let y = 0; y < AH; y++) { seed(y * AW); seed(y * AW + AW - 1); }
      while (qh < qt) {
        const i = queue[qh++], x = i % AW;
        if (x > 0) seed(i - 1);
        if (x < AW - 1) seed(i + 1);
        if (i >= AW) seed(i - AW);
        if (i < N - AW) seed(i + AW);
      }
      const hard = new Float32Array(N);
      for (let i = 0; i < N; i++) hard[i] = bg[i] ? 0 : 1;
      const mask = blur(hard, AW, AH, 1);

      // 2. Brightness, stretched over the person only, then sharpened (unsharp mask)
      const lo = percentile(lum, hard, 0.02), hi = percentile(lum, hard, 0.98);
      const norm = new Float32Array(N);
      for (let i = 0; i < N; i++) norm[i] = Math.min(1, Math.max(0, (lum[i] - lo) / Math.max(0.05, hi - lo)));
      const soft = blur(norm, AW, AH, 3);
      const sharp = new Float32Array(N);
      for (let i = 0; i < N; i++) sharp[i] = Math.min(1, Math.max(0, norm[i] + 0.6 * (norm[i] - soft[i])));

      // 3. Edges (eyes, brows, beard, collar) and the outline (hair, shoulders)
      const edges = sobel(blur(norm, AW, AH, 1), AW, AH);
      const eMax = Math.max(1e-3, percentile(edges, hard, 0.97));
      const rim = sobel(mask, AW, AH);
      const onRim = new Uint8Array(N);
      for (let i = 0; i < N; i++) onRim[i] = rim[i] > 0.02 ? 1 : 0;
      const rMax = Math.max(1e-3, percentile(rim, onRim, 0.9));

      // 4. Final brightness and how many dots each area gets
      const bright = new Float32Array(N);
      const weight = new Float32Array(N);
      let total = 0;
      for (let y = 0; y < AH; y++) {
        const v = (y + 0.5) / AH;
        const fadeV = 1 - smoothstep(0.8, 1, v); // no hard edge where the photo is cut off
        for (let x = 0; x < AW; x++) {
          const i = y * AW + x, u = (x + 0.5) / AW;
          const m = mask[i] * fadeV * smoothstep(0, 0.16, u) * (1 - smoothstep(0.84, 1, u));
          if (m < 0.02) continue;
          const e = Math.min(1, edges[i] / eMax), o = Math.min(1, rim[i] / rMax);
          const b = Math.min(1, 0.1 + 0.95 * Math.pow(sharp[i], 0.8) + 0.28 * e + 0.6 * o) * m;
          bright[i] = b;
          weight[i] = (0.22 + 0.78 * Math.pow(b, 0.85)) * m;
          total += weight[i];
        }
      }

      // 5. A grid with ordered (Bayer) dithering, like a halftone print: every point is
      //    kept where it is bright, a regular share of them where it is dark
      const rnd = random(0x9047a17);
      const at = (arr, x, y) => {
        const x0 = Math.max(0, Math.min(AW - 2, Math.floor(x - 0.5))), y0 = Math.max(0, Math.min(AH - 2, Math.floor(y - 0.5)));
        const fx = Math.min(1, Math.max(0, x - 0.5 - x0)), fy = Math.min(1, Math.max(0, y - 0.5 - y0));
        const i = y0 * AW + x0;
        return (arr[i] * (1 - fx) + arr[i + 1] * fx) * (1 - fy) + (arr[i + AW] * (1 - fx) + arr[i + AW + 1] * fx) * fy;
      };
      const grid = (pitch, out) => {
        let k = 0;
        for (let gy = 0, y = pitch / 2; y < AH; gy++, y += pitch) {
          for (let gx = 0, x = pitch / 2; x < AW; gx++, x += pitch) {
            const jx = x + (rnd() - 0.5) * 0.2 * pitch, jy = y + (rnd() - 0.5) * 0.2 * pitch;
            if (at(weight, jx, jy) > (BAYER[(gy & 3) * 4 + (gx & 3)] + 0.5) / 16) {
              k++;
              if (out) out.push([jx / AW, jy / AH, at(bright, jx, jy)]);
            }
          }
        }
        return k;
      };
      // pick the pitch that gives (just over) n points
      let pitch = Math.sqrt(total / n);
      for (let k = 0; k < 3; k++) pitch *= Math.sqrt(Math.max(1, grid(pitch)) / n) * (k === 2 ? 0.995 : 1);
      const pts = [];
      grid(pitch, pts);
      // exactly n: drop random extras, or add near-copies of bright dots
      while (pts.length > n) { const k = Math.floor(rnd() * pts.length); pts[k] = pts[pts.length - 1]; pts.pop(); }
      const base = pts.length;
      if (!base) throw new Error('cine-particles: no person found in the photo');
      for (let k = 0; pts.length < n; k++) {
        const p = pts[Math.floor(rnd() * base)];
        if (p[2] < 0.35 && k < n * 8) continue;
        pts.push([p[0] + (rnd() - 0.5) * pitch / AW, p[1] + (rnd() - 0.5) * pitch / AH, p[2]]);
      }

      // 6. Gather order: the face first, then outward; bright dots a little earlier
      const cx = 0.5, cy = (frame.crown + frame.chin) / 2, aspect = AW / AH;
      let dMax = 1e-3;
      const dist = pts.map((p) => { const d = Math.hypot((p[0] - cx) * aspect, p[1] - cy); dMax = Math.max(dMax, d); return d; });
      const data = new Float32Array(n * 4);
      for (let k = 0; k < n; k++) {
        const p = pts[k];
        data[k * 4] = p[0];
        data[k * 4 + 1] = p[1];
        data[k * 4 + 2] = p[2];
        data[k * 4 + 3] = Math.min(1, 0.55 * dist[k] / dMax + 0.3 * rnd() + 0.15 * (1 - p[2]));
      }
      return { data, spacing: pitch / AH };
    }

    return { random, sample, size: 320 };
  }

  // Runs inside the worker: pure arithmetic on the pixels (no canvas, so it never waits for the GPU)
  function portraitWorker() {
    const kit = portraitKit(); // eslint-disable-line no-undef
    self.onmessage = (e) => {
      const { px, AW, AH, n, frame } = e.data;
      try {
        const r = kit.sample(px, AW, AH, n, frame);
        self.postMessage({ ok: true, data: r.data, spacing: r.spacing }, [r.data.buffer]);
      } catch (err) {
        self.postMessage({ ok: false });
      }
      self.close();
    };
  }

  const kit = portraitKit();

  // Free-flight "genes" (aF, aM: 8 floats) for every particle, and the stars' targets
  function buildGenes(n, stars) {
    const rnd = kit.random(0x5eed2026);
    const genes = new Float32Array((n + stars) * 8);
    const starT = new Float32Array(stars * 4);
    for (let i = 0; i < n + stars; i++) {
      const o = i * 8;
      genes[o] = rnd() * 2 - 1;       // rest position: anywhere on the screen
      genes[o + 1] = rnd() * 2 - 1;
      genes[o + 2] = rnd();            // depth
      genes[o + 3] = rnd();
      genes[o + 4] = rnd() * TAU;      // drift direction
      genes[o + 5] = rnd();            // drift speed
      genes[o + 6] = rnd();
      genes[o + 7] = rnd();
    }
    for (let k = 0; k < stars; k++) {
      starT[k * 4] = rnd();
      starT[k * 4 + 1] = rnd();
      starT[k * 4 + 2] = 0.08 + 0.5 * Math.pow(rnd(), 3);
      starT[k * 4 + 3] = -1;
    }
    return { genes, starT };
  }

  function createCineParticles(canvas, options) {
    const opts = options || {};
    const fail = { ok: false, count: 0, software: false, ready: Promise.resolve(false) };
    if (!canvas || !canvas.getContext) return fail;

    const attrs = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'default' };
    // Prefer a real GPU; with software rendering, draw far fewer particles at 1x
    let software = false;
    let gl = getGL(Object.assign({ failIfMajorPerformanceCaveat: true }, attrs));
    if (!gl) { gl = getGL(attrs); software = !!gl; }
    if (!gl) return fail;

    function getGL(a) {
      try {
        return canvas.getContext('webgl2', a) || canvas.getContext('webgl', a) || canvas.getContext('experimental-webgl', a);
      } catch (e) {
        return null;
      }
    }

    const mobile = typeof opts.mobile === 'boolean' ? opts.mobile
      : (Math.min(window.innerWidth, window.screen ? screen.width : Infinity) < 768 || matchMedia('(pointer: coarse)').matches);
    let count = opts.count || (mobile ? 7000 : 14000);
    if (software) count = Math.min(count, 3500);
    const stars = Math.round(count * 0.06);
    const total = count + stars;
    const dprCap = software ? 1 : 2;
    const pixelBudget = mobile ? 2.6e6 : 4.6e6;   // keeps huge high-DPI screens cheap
    const { genes, starT } = buildGenes(count, stars);
    const targets = new Float32Array(total * 4);
    targets.set(starT, count * 4);

    const state = { release: -1, gather: -1, scatter: 0, stars: 0, time: 0, px: 0, py: 0, ps: 0, intensity: 1 };
    const layout = { ox: 0, oy: 0, ow: 1, oh: 1, x: 0, y: 0, w: 1, h: 1 };
    let spacing = 0.006;
    let res = null;     // GL resources
    let lost = false;
    let dpr = 1;

    function compile(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    }

    function init() {
      const isGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
      let divisor, drawInstanced;
      if (isGL2) {
        divisor = (loc, k) => gl.vertexAttribDivisor(loc, k);
        drawInstanced = (k) => gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, k);
      } else {
        const ext = gl.getExtension('ANGLE_instanced_arrays');
        if (!ext) throw new Error('cine-particles: no instancing');
        divisor = (loc, k) => ext.vertexAttribDivisorANGLE(loc, k);
        drawInstanced = (k) => ext.drawArraysInstancedANGLE(gl.TRIANGLES, 0, 6, k);
      }

      const vs = compile(gl.VERTEX_SHADER, VERT);
      const fs = compile(gl.FRAGMENT_SHADER, FRAG);
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.bindAttribLocation(prog, 0, 'aCorner');   // attribute 0 must be a per-vertex attribute
      gl.linkProgram(prog);
      // with KHR_parallel_shader_compile the driver links in the background; the status is read on first use
      const parallel = gl.getExtension('KHR_parallel_shader_compile');
      res = { prog, vs, fs, divisor, drawInstanced, parallel, linked: false };
    }

    // Finishes the setup once the program has linked (never blocks while the driver is still compiling)
    function finish(force) {
      if (!res || res.linked) return !!res;
      const { prog, vs, fs, parallel } = res;
      if (!force && parallel && !gl.getProgramParameter(prog, parallel.COMPLETION_STATUS_KHR)) return false;
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) {
        throw new Error('cine-particles: ' + (gl.getShaderInfoLog(vs) || '') + (gl.getShaderInfoLog(fs) || '') + gl.getProgramInfoLog(prog));
      }
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.useProgram(prog);

      const corners = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, corners);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
      const locCorner = gl.getAttribLocation(prog, 'aCorner');
      gl.enableVertexAttribArray(locCorner);
      gl.vertexAttribPointer(locCorner, 2, gl.FLOAT, false, 0, 0);
      res.divisor(locCorner, 0);

      const geneBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, geneBuf);
      gl.bufferData(gl.ARRAY_BUFFER, genes, gl.STATIC_DRAW);
      ['aF', 'aM'].forEach((name, k) => {
        const loc = gl.getAttribLocation(prog, name);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, k * 16);
        res.divisor(loc, 1);
      });

      const targetBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, targetBuf);
      gl.bufferData(gl.ARRAY_BUFFER, targets, gl.DYNAMIC_DRAW);
      const locT = gl.getAttribLocation(prog, 'aT');
      gl.enableVertexAttribArray(locT);
      gl.vertexAttribPointer(locT, 4, gl.FLOAT, false, 16, 0);
      res.divisor(locT, 1);

      const u = {};
      ['uView', 'uDpr', 'uTime', 'uRelease', 'uGather', 'uScatter', 'uStars', 'uIntensity', 'uRect', 'uOrigin', 'uDot', 'uPointer']
        .forEach((name) => { u[name] = gl.getUniformLocation(prog, name); });

      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);       // light adds up
      gl.clearColor(0, 0, 0, 0);
      Object.assign(res, { corners, geneBuf, targetBuf, u, linked: true });
      // one invisible draw, so the driver finishes its work long before the first visible frame
      gl.uniform2f(u.uView, Math.max(1, canvas.width), Math.max(1, canvas.height));
      gl.uniform1f(u.uIntensity, 0);
      res.drawInstanced(total);
      return true;
    }

    function uploadTargets() {
      if (!res || !res.linked || lost) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, res.targetBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, targets);
    }

    function resize() {
      const cw = Math.max(1, canvas.clientWidth), ch = Math.max(1, canvas.clientHeight);
      dpr = Math.max(0.5, Math.min(window.devicePixelRatio || 1, dprCap, Math.sqrt(pixelBudget / (cw * ch))));
      const w = Math.max(1, Math.round(cw * dpr));
      const h = Math.max(1, Math.round(ch * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    }

    let blank = false; // the canvas is known to be empty
    function render(force) {
      if (lost || !res) return;
      const empty = state.release < 0 && state.stars <= 0;
      if (empty && !force) {
        // nothing to draw: clear once, and do not touch the program (asking whether it has
        // finished compiling can block until it has)
        if (!blank) { gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.COLOR_BUFFER_BIT); blank = true; }
        return;
      }
      try {
        if (!finish(force)) return;
      } catch (e) {
        lost = true;
        return;
      }
      const w = canvas.width, h = canvas.height;
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT);
      blank = empty;
      if (empty) return;
      // CSS px from the canvas top-left (y down) -> device px from the centre (y up)
      const sx = w / Math.max(1, canvas.clientWidth), sy = h / Math.max(1, canvas.clientHeight);
      const u = res.u;
      gl.uniform2f(u.uView, w, h);
      gl.uniform1f(u.uDpr, dpr);
      gl.uniform1f(u.uTime, state.time % PERIOD);
      gl.uniform1f(u.uRelease, Math.min(state.release, 600));
      gl.uniform1f(u.uGather, Math.min(state.gather, 600));
      gl.uniform1f(u.uScatter, state.scatter);
      gl.uniform1f(u.uStars, state.stars);
      gl.uniform1f(u.uIntensity, state.intensity);
      gl.uniform4f(u.uRect, (layout.x + layout.w / 2) * sx - w / 2, h / 2 - (layout.y + layout.h / 2) * sy, layout.w * sx, layout.h * sy);
      gl.uniform4f(u.uOrigin, layout.ox * sx - w / 2, h / 2 - layout.oy * sy, layout.ow / 2 * sx, layout.oh / 2 * sy);
      gl.uniform1f(u.uDot, spacing * layout.h * sy);
      gl.uniform3f(u.uPointer, state.px, state.py, state.ps);
      res.drawInstanced(total);
    }

    function onLost(e) { e.preventDefault(); lost = true; res = null; }
    function onRestored() {
      try { lost = false; init(); finish(true); uploadTargets(); resize(); render(); } catch (e) { lost = true; }
    }
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    try {
      init();
    } catch (e) {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      return fail;
    }
    resize();

    // Load the photo and turn it into particle targets. The browser decodes and shrinks it off
    // the main thread; reading the small result is about a millisecond; the sampling arithmetic
    // runs in a worker (or, where workers are unavailable, here when the page is idle).
    const frame = Object.assign({ crown: 0.15, chin: 0.64 }, opts.portrait || {});
    let aspect = 0;
    let startSampling = null;
    const ready = new Promise((resolve) => {
      if (!frame.src) { resolve(false); return; }
      const done = (r) => {
        targets.set(r.data, 0);
        spacing = r.spacing;
        uploadTargets();
        resolve(true);
      };
      const sampleHere = (px, AW, AH) => {
        const go = () => {
          try { done(kit.sample(px, AW, AH, count, frame)); } catch (e) { resolve(false); }
        };
        if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 400 }); else setTimeout(go, 0);
      };
      const sample = (px, AW, AH) => {
        let worker = null, url = '';
        try {
          url = URL.createObjectURL(new Blob(['const portraitKit = ' + portraitKit + ';\n(' + portraitWorker + ')();'], { type: 'text/javascript' }));
          worker = new Worker(url);
        } catch (e) {
          if (url) URL.revokeObjectURL(url);
          sampleHere(px, AW, AH);
          return;
        }
        worker.onmessage = (e) => { URL.revokeObjectURL(url); if (e.data && e.data.ok) done(e.data); else sampleHere(px, AW, AH); };
        worker.onerror = (e) => { e.preventDefault(); URL.revokeObjectURL(url); sampleHere(px, AW, AH); };
        worker.postMessage({ px, AW, AH, n: count, frame: { crown: frame.crown, chin: frame.chin } });
      };
      // Reading the pixels copies the shrunk photo out of GPU memory, which waits for the GPU:
      // instant when it is idle, slow while it is busy (on a first visit it is busy for a moment
      // preparing the page). So by default this starts at once, and with { defer: true } the
      // caller chooses a calm moment with sample().
      startSampling = () => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = async () => {
          try {
            if (img.decode) await img.decode().catch(() => {});
            aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
            const AW = kit.size, AH = Math.max(1, Math.round(AW / aspect));
            let small = null;
            try { small = await createImageBitmap(img, { resizeWidth: AW, resizeHeight: AH, resizeQuality: 'high' }); } catch (e) { /* draw the photo itself */ }
            const cv = document.createElement('canvas');
            cv.width = AW; cv.height = AH;
            const ctx = cv.getContext('2d', { willReadFrequently: true });
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(small || img, 0, 0, AW, AH);
            if (small && small.close) small.close();
            sample(ctx.getImageData(0, 0, AW, AH).data, AW, AH);
          } catch (e) {
            resolve(false);
          }
        };
        img.onerror = () => resolve(false);
        img.src = frame.src;
      };
    });
    const sampleOnce = () => { if (startSampling) { const s = startSampling; startSampling = null; s(); } };
    if (!frame.defer) sampleOnce();

    const clamp01 = (v) => Math.max(0, Math.min(1, +v || 0));
    const api = {
      ok: true,
      count,
      software,
      ready,
      sample: sampleOnce,                // start sampling the photo (when created with portrait.defer)
      get spacing() { return spacing; },
      get aspect() { return aspect; },   // photo width / height (0 until it has loaded)
      setRelease(s) { state.release = +s || 0; },
      setGather(s) { state.gather = +s || 0; },
      setScatter(x) { state.scatter = clamp01(x); },
      setStars(a) { state.stars = clamp01(a); },
      setTime(s) { state.time = Math.max(0, +s || 0); },
      setPointer(x, y, s) {
        state.px = Math.max(-1.5, Math.min(1.5, +x || 0));
        state.py = Math.max(-1.5, Math.min(1.5, +y || 0));
        state.ps = clamp01(s);
      },
      setIntensity(a) { state.intensity = clamp01(a); },
      setLayout(l) {
        if (l.origin) Object.assign(layout, { ox: l.origin.x, oy: l.origin.y, ow: l.origin.w, oh: l.origin.h });
        if (l.portrait) Object.assign(layout, { x: l.portrait.x, y: l.portrait.y, w: l.portrait.w, h: l.portrait.h });
      },
      // finish compiling now (blocking) and draw the current state; for a still frame that is needed at once
      warmUp() { render(true); },
      resize,
      render() { render(false); },
      destroy() {
        canvas.removeEventListener('webglcontextlost', onLost);
        canvas.removeEventListener('webglcontextrestored', onRestored);
        if (res && !gl.isContextLost()) {
          if (res.linked) {
            gl.deleteBuffer(res.corners);
            gl.deleteBuffer(res.geneBuf);
            gl.deleteBuffer(res.targetBuf);
          }
          gl.deleteProgram(res.prog);
        }
        res = null;
        lost = true;
      },
    };
    return api;
  }

  createCineParticles.GATHER_TIME = GATHER_TIME;
  window.createCineParticles = createCineParticles;
})();
