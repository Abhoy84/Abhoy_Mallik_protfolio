/* =========================================================
   cine-particles.js: the WebGL particle burst and star field
   behind the PORTFOLIO heading (driven by js/cinematic.js).

   The whole simulation runs in the vertex shader as a pure
   function of time: every particle has fixed random "genes"
   (direction, speed, drag, life, size, brightness) and the
   shader computes where it is at any moment. There is no
   per-particle work on the CPU, and the intro can be paused,
   skipped or scrubbed without the field getting out of sync.

   window.createCineParticles(canvas, options) returns:
     ok, count, software
     setAge(s)          seconds since the burst (below 0: nothing yet)
     setTime(s)         ambient clock: drift, twinkle, slow camera sway
     setZoom(z)         0 = intro camera (close), 1 = hero camera (pulled back)
     setPointer(x, y, s)  pointer in -1..1 (y up) and strength 0..1
     setIntensity(a)    overall brightness 0..1
     resize()           after the canvas changed size
     render()           draw one frame from the current state
     destroy()
   options: { count, mobile } overrides.
   ========================================================= */
(() => {
  'use strict';

  const TAU = Math.PI * 2;
  // The ambient clock wraps after this many seconds. Every ambient rate in the
  // shader is a whole multiple of 0.01 rad/s, so the wrap is seamless.
  const PERIOD = Math.PI * 200;

  const VERT = `
precision highp float;

attribute vec2 aCorner;   // quad corner (-1..1)
attribute vec4 aA;        // direction xyz, travel distance
attribute vec4 aB;        // drag, life (>= 999: stays), radius (CSS px), brightness
attribute vec4 aC;        // seed, seed, class, twinkle rate (rad/s)

uniform vec2 uView;       // drawing buffer size in device px
uniform float uDpr;
uniform float uAge;
uniform float uTime;
uniform float uZoom;
uniform vec3 uPointer;    // x, y (-1..1), strength
uniform float uIntensity;

varying vec2 vLocal;      // position inside the sprite, in radii (x runs along the motion)
varying vec3 vShape;      // half streak length (radii), out-of-focus disc look, flare taper
varying vec3 vColor;

const float F = 2.0;          // focal length
const float D0 = 2.15;        // camera distance during the intro
const float D1 = 3.1;         // camera distance in the hero (pulled back)
const float SHUTTER = 0.022;  // motion blur (seconds)

// Classes: 0 core flash, 1 spark, 2 dust, 3 star, 4 bokeh, 5 lens flare

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }

// Swirly, divergence-free (ABC) flow: neighbours move together like smoke
vec3 flow(vec3 q) {
  return vec3(sin(q.z) + 0.6 * cos(q.y), 0.8 * sin(q.x) + cos(q.z), 0.6 * sin(q.y) + 0.8 * cos(q.x));
}

vec3 worldPos(float t, float cls) {
  float travel = 1.0 - exp(-aB.x * t);            // drag: fast start, gentle stop
  vec3 p = aA.xyz * (aA.w * travel);
  if (cls < 2.5) p *= vec3(1.22, 0.86, 1.0);        // the burst opens wider than tall, like the word
  float grow = 1.0 - exp(-0.9 * t);
  float amp = cls < 1.5 ? 0.035 : (cls < 2.5 ? 0.14 : (cls < 3.5 ? 0.05 : 0.09));
  p += flow(p * 1.7 + vec3(0.07, 0.05, 0.06) * uTime) * amp * (0.55 + aC.x) * grow;
  // a slight galaxy twist (inner cloud turns further) and a very slow rotation of the whole field
  float twist = (aC.x - 0.5) * 0.7 * grow / (0.5 + length(p.xy));
  p.xy = rot(twist + 0.01 * uTime) * p.xy;
  // on tall (portrait) screens the lasting star field is stretched to fill the height
  if (aB.y > 999.0) p.y *= max(1.0, uView.y / uView.x * 0.8);
  return p;
}

vec3 camera(vec3 p) {
  float yaw = 0.05 * sin(0.07 * uTime) + uPointer.x * uPointer.z * 0.07;
  float pitch = 0.035 * sin(0.05 * uTime + 1.3) - uPointer.y * uPointer.z * 0.045;
  p.xz = rot(yaw) * p.xz;
  p.yz = rot(pitch) * p.yz;
  return p;
}

// xy: device px from the canvas centre (y up), z: perspective scale, w: depth
vec4 project(vec3 p, float D) {
  float depth = D - p.z;
  float s = F / max(depth, 0.05);
  return vec4(p.xy * s * uView.x * 0.5, s, depth);
}

void main() {
  vLocal = aCorner; vShape = vec3(0.0); vColor = vec3(0.0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // culled unless set below
  float t = uAge;
  if (t < 0.0 || uIntensity <= 0.0) return;

  float cls = aC.z;
  float D = mix(D0, D1, uZoom);
  float ignite = smoothstep(0.0, 0.03 + 0.05 * aC.x, t);
  float heat = exp(-5.0 * t) * step(cls, 2.5);
  vec2 c, u = vec2(1.0, 0.0);
  float h = 0.0, r, b, hard = 0.0, taper = 0.0, streaky = 0.0;

  if (cls < 0.5) {
    // hot core: a few large glows that swell and fade in a fraction of a second
    c = vec2(0.0);
    r = aB.z * uDpr * (0.55 + 1.1 * (1.0 - exp(-7.0 * t))) * (D0 / D);
    b = aB.w * ignite * exp(-5.5 * t);
  } else if (cls > 4.5) {
    // anamorphic lens flare: a thin horizontal line of light at the detonation
    c = vec2(0.0);
    h = uView.x * 0.46 * (1.0 - exp(-12.0 * t));
    r = aB.z * uDpr;
    b = aB.w * ignite * exp(-3.0 * t);
    taper = 1.0;
  } else {
    streaky = 1.0;
    vec3 p0 = camera(worldPos(t, cls));
    vec3 p1 = camera(worldPos(max(t - SHUTTER, 0.0), cls));
    vec4 s0 = project(p0, D);
    vec4 s1 = project(p1, D);

    // brightness over time
    if (aB.y > 999.0) {
      // stays: bright while the burst is hot, then settles and twinkles
      float burst = aB.w * (cls > 3.5 ? 2.5 : 1.8);
      b = mix(aB.w, burst, exp(-t / 0.9));
      float tw = 0.5 + 0.5 * sin(aC.w * uTime + aC.y * 6.2831);
      b *= 0.72 + 0.5 * tw * tw * tw;
    } else {
      b = aB.w * (1.0 - smoothstep(aB.y * 0.45, aB.y, t));
    }
    b *= ignite * (1.0 + 2.2 * heat);

    // size with perspective; particles in front of the focal plane go out of focus
    r = aB.z * uDpr * s0.z * (D0 / F);
    float coc = max(p0.z, 0.0) * 14.0 / max(s0.w, 0.05) * uDpr;
    float rd = sqrt(r * r + coc * coc);
    b *= mix((r * r) / (rd * rd), 1.0, step(3.5, cls));   // the same light spread over a bigger disc
    r = rd;
    b *= smoothstep(0.12, 0.5, s0.w);               // vanish before reaching the camera
    b *= 1.0 - 0.4 * clamp(-p0.z / 2.6, 0.0, 1.0);  // distant ones are a little dimmer
    hard = step(3.5, cls) * smoothstep(1.5, 7.0, coc / uDpr);

    // the pointer gently pushes nearby particles aside and lights them up
    vec2 dp = s0.xy - uPointer.xy * uView * 0.5;
    float rad = 0.2 * uView.x;
    float near = exp(-dot(dp, dp) / (rad * rad));
    vec2 push = (dp / max(length(dp), 1e-3)) * near * uPointer.z * 0.035 * uView.x * min(s0.z, 1.6);
    b *= 1.0 + 0.7 * uPointer.z * exp(-dot(dp, dp) / (0.3 * rad * rad));

    // motion streak between the positions now and one shutter earlier
    vec2 d = s0.xy - s1.xy;
    float len = length(d);
    if (len > 1e-3) u = d / len;
    h = 0.5 * len;
    c = 0.5 * (s0.xy + s1.xy) + push;
  }

  // sub-pixel particles: drawn at a stable minimum size (no shimmer); burst particles get dimmer, stars keep their light
  float rMin = 1.8;
  if (r < rMin) { b *= mix(r / rMin, 1.0, step(2.5, cls) * step(cls, 3.5)); r = rMin; }
  r = min(r, 220.0 * uDpr);
  b *= mix(1.0, min(1.0, 2.2 * r / (r + h)), streaky);   // a long streak spreads its light
  b *= uIntensity;
  if (b < 0.0015) return;

  vec3 silver = mix(vec3(1.0), vec3(0.80, 0.87, 1.0), aC.x * 0.7);
  vColor = mix(silver, vec3(1.0, 0.95, 0.88), heat) * b;

  vec2 pos = c + u * (aCorner.x * (h + r)) + vec2(-u.y, u.x) * (aCorner.y * r);
  gl_Position = vec4(pos / (uView * 0.5), 0.0, 1.0);
  vLocal = vec2(aCorner.x * (h + r) / r, aCorner.y);
  vShape = vec3(h / r, hard, taper);
}
`;

  const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vLocal;
varying vec3 vShape;
varying vec3 vColor;

void main() {
  float hl = vShape.x;
  float dx = max(abs(vLocal.x) - hl, 0.0);
  float d2 = min(dx * dx + vLocal.y * vLocal.y, 1.0);
  float soft = (exp(-4.5 * d2) - 0.011109) * 1.011234;            // gaussian, 0 at the rim
  float disc = (1.0 - smoothstep(0.5, 1.0, sqrt(d2))) * (0.7 + 0.3 * d2);
  float a = mix(soft, disc, vShape.y);
  float along = clamp(vLocal.x / (hl + 1.0), -1.0, 1.0);          // -1 tail .. 1 head
  a *= mix(1.0, 0.62 + 0.38 * along, hl / (hl + 1.0) * (1.0 - vShape.z));  // streaks: brightest at the head
  float ends = 1.0 - abs(along);
  a *= mix(1.0, ends * ends, vShape.z);                             // flare: fades toward both ends
  vec3 c = vColor * a;
  gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
}
`;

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

  // Particle "genes": 12 floats each (aA, aB, aC)
  function buildParticles(n) {
    const rnd = random(0x5eed2026);
    const data = new Float32Array(n * 12);
    let i = 0;
    const put = (dx, dy, dz, dist, drag, life, size, bright, s0, s1, cls, tw) => {
      const o = i * 12;
      data[o] = dx; data[o + 1] = dy; data[o + 2] = dz; data[o + 3] = dist;
      data[o + 4] = drag; data[o + 5] = life; data[o + 6] = size; data[o + 7] = bright;
      data[o + 8] = s0; data[o + 9] = s1; data[o + 10] = cls; data[o + 11] = tw;
      i++;
    };
    const sphere = () => {
      const z = rnd() * 2 - 1, a = rnd() * TAU, s = Math.sqrt(1 - z * z);
      return [s * Math.cos(a), s * Math.sin(a), z];
    };
    const toward = (x, y, z) => { const d = Math.hypot(x, y, z) || 1e-3; return [x / d, y / d, z / d, d]; };
    const rate = (lo, hi) => Math.round((lo + rnd() * (hi - lo)) * 100) / 100; // multiple of 0.01 rad/s

    // hot core and lens flare
    [[30, 1.0], [62, 0.5], [115, 0.24], [200, 0.11]].forEach(([size, b]) => put(0, 0, 0, 0, 1, 1.2, size, b, rnd(), rnd(), 0, 0));
    put(0, 0, 0, 0, 1, 2, 1.3, 0.75, 0.5, 0.5, 5, 0);
    put(0, 0, 0, 0, 1, 2, 9, 0.16, 0.5, 0.5, 5, 0);

    const rest = n - i;
    const nBokeh = Math.min(90, Math.round(rest * 0.008));
    const nStars = Math.round(rest * 0.22);
    const nSparks = Math.round(rest * 0.26);
    const nDust = rest - nBokeh - nStars - nSparks;

    // sparks: fast, thin, short-lived; most fly off screen
    for (let j = 0; j < nSparks; j++) {
      const [x, y, z] = sphere();
      put(x, y, z, 1.1 + 3.4 * Math.pow(rnd(), 0.75), 1.5 + 2 * rnd(), 0.35 + 1.25 * Math.pow(rnd(), 1.6),
        0.5 + 0.9 * Math.pow(rnd(), 3), 0.55 + 0.75 * rnd(), rnd(), rnd(), 1, 0);
    }
    // dust: a dense, slower cloud that billows and slowly dissolves (a few large soft puffs give it volume)
    for (let j = 0; j < nDust; j++) {
      const [x, y, z] = sphere();
      const puff = rnd() < 0.06;
      put(x, y, z, 0.06 + 1.5 * Math.pow(rnd(), 1.6), 2 + 3 * rnd(), 1.6 + 3.8 * Math.pow(rnd(), 1.2),
        puff ? 5 + 9 * rnd() : 0.55 + 1.5 * Math.pow(rnd(), 3),
        puff ? 0.05 + 0.06 * rnd() : 0.35 + 1.1 * Math.pow(rnd(), 2.5), rnd(), rnd(), 2, 0);
    }
    // stars: thrown out by the burst, they stay as a sparse, deep, twinkling field
    for (let j = 0; j < nStars; j++) {
      const a = rnd() * TAU, rr = 2.7 * Math.sqrt(rnd());
      const [x, y, z, d] = toward(Math.cos(a) * rr, Math.sin(a) * rr * 0.75, -2.6 + 2.9 * rnd());
      put(x, y, z, d, 0.9 + 1.7 * rnd(), 1000, 0.7 + 1.3 * Math.pow(rnd(), 3),
        0.1 + 1.1 * Math.pow(rnd(), 4), rnd(), rnd(), 3, rate(0.6, 2.5));
    }
    // bokeh: a few out-of-focus specks close to the camera, for depth
    for (let j = 0; j < nBokeh; j++) {
      const a = rnd() * TAU, rr = 1.25 * Math.sqrt(rnd());
      const [x, y, z, d] = toward(Math.cos(a) * rr * 1.2, Math.sin(a) * rr * 0.8, 0.35 + 1.25 * rnd());
      const stays = rnd() < 0.45;
      put(x, y, z, d, 0.7 + 0.9 * rnd(), stays ? 1000 : 1.8 + 2.6 * rnd(), 1.4 + 2.2 * rnd(),
        stays ? 0.035 + 0.045 * rnd() : 0.08 + 0.12 * rnd(), rnd(), rnd(), 4, rate(0.2, 0.6));
    }
    return data;
  }

  function createCineParticles(canvas, options) {
    const opts = options || {};
    const fail = { ok: false, count: 0, software: false };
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
    let count = opts.count || (mobile ? 6000 : 14000);
    if (software) count = Math.min(count, 2500);
    const dprCap = software ? 1 : 2;
    const pixelBudget = mobile ? 2.6e6 : 4.6e6;   // keeps huge high-DPI screens cheap
    const data = buildParticles(count);

    const state = { age: -1, time: 0, zoom: 0, px: 0, py: 0, ps: 0, intensity: 1 };
    let res = null;     // GL resources
    let lost = false;
    let dpr = 1;

    function compile(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        const msg = gl.getShaderInfoLog(s);
        gl.deleteShader(s);
        throw new Error('cine-particles shader: ' + msg);
      }
      return s;
    }

    function init() {
      const isGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
      let divisor, drawInstanced;
      if (isGL2) {
        divisor = (loc, n) => gl.vertexAttribDivisor(loc, n);
        drawInstanced = (n) => gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
      } else {
        const ext = gl.getExtension('ANGLE_instanced_arrays');
        if (!ext) throw new Error('cine-particles: no instancing');
        divisor = (loc, n) => ext.vertexAttribDivisorANGLE(loc, n);
        drawInstanced = (n) => ext.drawArraysInstancedANGLE(gl.TRIANGLES, 0, 6, n);
      }

      const vs = compile(gl.VERTEX_SHADER, VERT);
      const fs = compile(gl.FRAGMENT_SHADER, FRAG);
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.bindAttribLocation(prog, 0, 'aCorner');   // attribute 0 must be a per-vertex attribute
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) {
        throw new Error('cine-particles link: ' + gl.getProgramInfoLog(prog));
      }
      gl.useProgram(prog);

      const corners = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, corners);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
      const locCorner = gl.getAttribLocation(prog, 'aCorner');
      gl.enableVertexAttribArray(locCorner);
      gl.vertexAttribPointer(locCorner, 2, gl.FLOAT, false, 0, 0);
      divisor(locCorner, 0);

      const genes = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, genes);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      ['aA', 'aB', 'aC'].forEach((name, k) => {
        const loc = gl.getAttribLocation(prog, name);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 48, k * 16);
        divisor(loc, 1);
      });

      const u = {};
      ['uView', 'uDpr', 'uAge', 'uTime', 'uZoom', 'uPointer', 'uIntensity'].forEach((name) => {
        u[name] = gl.getUniformLocation(prog, name);
      });

      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);       // light adds up
      gl.clearColor(0, 0, 0, 0);
      res = { prog, corners, genes, u, drawInstanced };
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

    function render() {
      if (lost || !res) return;
      const w = canvas.width, h = canvas.height;
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (state.age < 0) return;
      const u = res.u;
      gl.uniform2f(u.uView, w, h);
      gl.uniform1f(u.uDpr, dpr);
      gl.uniform1f(u.uAge, Math.min(state.age, 600));
      gl.uniform1f(u.uTime, state.time % PERIOD);
      gl.uniform1f(u.uZoom, state.zoom);
      gl.uniform3f(u.uPointer, state.px, state.py, state.ps);
      gl.uniform1f(u.uIntensity, state.intensity);
      res.drawInstanced(count);
    }

    function onLost(e) { e.preventDefault(); lost = true; res = null; }
    function onRestored() {
      try { init(); lost = false; resize(); render(); } catch (e) { lost = true; }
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

    const clamp01 = (v) => Math.max(0, Math.min(1, +v || 0));
    return {
      ok: true,
      count,
      software,
      setAge(s) { state.age = +s || 0; },
      setTime(s) { state.time = Math.max(0, +s || 0); },
      setZoom(z) { state.zoom = clamp01(z); },
      setPointer(x, y, s) {
        state.px = Math.max(-1.5, Math.min(1.5, +x || 0));
        state.py = Math.max(-1.5, Math.min(1.5, +y || 0));
        state.ps = clamp01(s);
      },
      setIntensity(a) { state.intensity = clamp01(a); },
      // one invisible draw so shader compilation never stalls the first visible frame
      warmUp() {
        const keep = Object.assign({}, state);
        state.age = 0.5; state.intensity = 0;
        render();
        Object.assign(state, keep);
        render();
      },
      resize,
      render,
      destroy() {
        canvas.removeEventListener('webglcontextlost', onLost);
        canvas.removeEventListener('webglcontextrestored', onRestored);
        if (res && !gl.isContextLost()) {
          gl.deleteBuffer(res.corners);
          gl.deleteBuffer(res.genes);
          gl.deleteProgram(res.prog);
        }
        res = null;
        lost = true;
      },
    };
  }

  window.createCineParticles = createCineParticles;
})();
