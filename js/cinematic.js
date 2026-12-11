/* =========================================================
   cinematic.js: the black landing hero at the top of the page.
   1. Intro timeline (GSAP): a glowing "!" tips over and spills the
      letters of the name in 3D; the name flips, letter by letter,
      into PORTFOLIO; the word settles low in the frame; thousands of
      particles burst out of it and float, then rush in and rebuild a
      portrait made from the photo; the navigation fades in.
   2. Drives the WebGL particle field (js/cine-particles.js).
   3. Hero behaviour: phone menu, pointer interaction, the portrait
      scattering on scroll, pausing when off-screen, hiding the
      dock at the top.
   Every part is optional: if this file or GSAP fails to load,
   the hero simply shows in its final state (see css/cinematic.css).
   ========================================================= */
(() => {
  'use strict';

  const root = document.documentElement;
  const cine = document.querySelector('.cine');
  if (!cine) return;

  const $ = (s) => cine.querySelector(s);
  const $$ = (s) => [...cine.querySelectorAll(s)];
  const stage = $('.cine__stage');
  const canvas = $('.cine__fx');
  const glow = $('.cine__glow');
  const nav = $('.cine__nav');
  const toggle = $('.cine__toggle');
  const links = $('.cine__links');
  const lockup = $('.cine__lockup');
  const title = $('.cine__title');
  const word = $('.cine__word');
  const chars = $$('.cine__ch');
  const name = $('.cine__name');
  const nameChars = $$('.cine__nch');
  const bang = $('.cine__bang');
  const bar = $('.cine__bar');
  const dot = $('.cine__dot');
  const meta = $('.cine__meta');
  const metaItems = $$('.cine__role, .cine__actions > *');
  const skipBtn = $('.cine__skip');
  const navItems = [...nav.querySelectorAll('.cine__brand, .cine__toggle, .cine__links li')];

  const gsap = window.gsap;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const onMedia = (mq, fn) => (mq.addEventListener ? mq.addEventListener('change', fn) : mq.addListener(fn));
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const themeColor = themeMeta ? themeMeta.getAttribute('content') : '';

  // Tells the failsafe in <head> that this script is alive
  window.__cineBooted = true;

  /* ---------- The photo the particles rebuild ----------
     crown, chin: top of the hair and the chin, as fractions of the photo height.
     face: width of the face as a fraction of the photo width. Used to frame the face. */
  const PORTRAIT = { src: 'assets/img/portrait.jpg', crown: 0.15, chin: 0.64, face: 0.42 };

  /* ---------- Timing of the intro (seconds) ---------- */
  const GATHER = (window.createCineParticles && window.createCineParticles.GATHER_TIME) || 1.85;
  const T = {
    dot: 0.2,       // the dot of the "!" lights up
    bar: 0.5,       // its bar rises
    tip: 1.0,       // the bar tips over...
    sweep: 1.2,     // ...and sweeps across, spilling the letters of the name
    flip: 2.7,      // the name flips, letter by letter, into PORTF...
    grow: 3.2,      // ...and O, L, I, O join: PORTFOLIO
    settle: 4.0,    // the word settles low in the frame
    release: 4.72,  // the particles burst out of it and float
    gather: 5.55,   // they rush in and rebuild the portrait
    nav: 6.0,       // the navigation fades in
  };
  T.end = T.gather + GATHER + 0.15;
  const SWEEP = 0.85;              // how long the bar takes to sweep across
  const TIP = [-72, 64];           // bar angles at the start and end of the sweep (degrees)

  let introDone = root.getAttribute('data-intro') !== 'play';

  /* ---------- State shared by the timeline and the particle field ---------- */
  const view = {
    release: -1,  // seconds since the particles were released (-1: not yet)
    gather: -1,   // seconds since they started to rebuild the portrait (-1: not yet)
    stars: 0,     // faint background stars 0..1
    scatter: 0,   // 0..1, the portrait flies apart as the hero scrolls away
    time: 0,      // ambient clock
  };
  const pointer = { x: 0, y: 0, s: 0, tx: 0, ty: 0, ts: 0 };
  let field = null;         // particle field (WebGL), created lazily
  let fieldTried = false;
  let portrait = null;      // null: loading, true: ready, false: failed
  let waiting = false;      // the intro is paused until the portrait is ready
  let tl = null;            // intro timeline
  let timelineOwnsAge = false;
  let inView = false;
  let running = false;
  let rafId = 0;
  let lastNow = 0;

  /* ---------- Particle field ---------- */
  function ensureField() {
    if (field || fieldTried || !canvas) return field;
    fieldTried = true;
    if (typeof window.createCineParticles !== 'function') return null;
    try {
      // with an intro, the photo is sampled once the pre-roll is over (a calm moment for the GPU)
      const defer = !introDone && !!gsap && !reduceMotion.matches;
      const f = window.createCineParticles(canvas, { portrait: Object.assign({ defer }, PORTRAIT) });
      field = f && f.ok ? f : null;
    } catch (e) {
      field = null;
    }
    if (field) {
      layoutField();
      field.ready.then(onPortrait);
    } else {
      portrait = false;
    }
    return field;
  }

  function onPortrait(ok) {
    portrait = ok;
    layoutField();
    if (waiting) {
      waiting = false;
      if (tl && !introDone) tl.play();
    } else if (introDone) {
      // the intro is over (or never ran): show the portrait
      if (ok && view.gather < 0) {
        if (view.release < 0) { view.release = 60; view.gather = 60; view.stars = 1; fadeCanvasIn(); }
        else view.gather = 0; // the particles are floating already: let them gather now
      } else if (!ok && view.release < 0) {
        view.release = 60;    // no photo: the particles stay as a starry background
        fadeCanvasIn();
      }
      if (!running) still();
    }
  }

  function fadeCanvasIn() {
    if (gsap && !reduceMotion.matches) gsap.fromTo(canvas, { opacity: 0 }, { opacity: 1, duration: 0.9, ease: 'power1.out', clearProps: 'opacity' });
  }

  // Where the particles burst from (the word) and where the portrait goes: the face between
  // the navigation and the word, the shoulders behind the word.
  function layoutField() {
    const W = stage.clientWidth, H = stage.clientHeight;
    if (!W || !H) return;
    const font = title.offsetHeight;
    const wordTop = lockup.offsetTop;
    const aspect = (field && field.aspect) || 1104 / 1424;
    const head = PORTRAIT.chin - PORTRAIT.crown;                        // top of the hair to the chin, in photo heights
    const crownMin = Math.max(0.15 * H, nav.offsetHeight + 0.04 * H);
    const chinMax = wordTop + 0.137 * font - 0.11 * H;                   // a little above the letters
    let P = Math.max(0.2 * H, (chinMax - crownMin) / head);              // photo height that fills the space...
    P = Math.min(P, Math.min(0.46 * W, 0.3 * H) / (PORTRAIT.face * aspect)); // ...unless the face gets too big (tall screens)
    const chinY = chinMax - Math.max(0, chinMax - crownMin - head * P) * 0.4; // spare room: lift the head a little
    const pw = P * aspect;
    const top = chinY - PORTRAIT.chin * P;
    glow.style.top = (top + (PORTRAIT.crown + PORTRAIT.chin) / 2 * P) + 'px';
    if (!field) return;
    field.setLayout({
      origin: { x: W / 2, y: wordTop + font / 2, w: word.offsetWidth * 0.92, h: font * 0.55 },
      portrait: { x: (W - pw) / 2, y: top, w: pw, h: P },
    });
  }

  function push() {
    field.setRelease(view.release);
    field.setGather(view.gather);
    field.setStars(view.stars);
    field.setScatter(view.scatter);
    field.setTime(view.time);
    field.setPointer(pointer.x, pointer.y, pointer.s);
  }
  function draw() {
    if (!field) return;
    push();
    field.render();
  }

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    view.time += dt;
    if (!timelineOwnsAge) {
      if (view.release >= 0) view.release += dt;
      if (view.gather >= 0) {
        view.gather += dt;
        view.stars = Math.min(1, view.stars + dt / 1.5);
      }
    }
    // the portrait flies apart as the hero scrolls away
    const h = stage.offsetHeight || window.innerHeight;
    view.scatter = introDone ? Math.min(1, Math.max(0, (window.scrollY / h - 0.02) / 0.75)) : 0;
    // the pointer eases toward its target, so the field reacts with a little inertia
    const k = 1 - Math.exp(-dt * 5);
    pointer.x += (pointer.tx - pointer.x) * k;
    pointer.y += (pointer.ty - pointer.y) * k;
    pointer.s += (pointer.ts - pointer.s) * (1 - Math.exp(-dt * 2.5));
    draw();
  }

  // Reduced motion (or a paused loop): one still frame; with reduced motion, of the finished portrait
  function still() {
    if (!field || !inView) return;
    if (reduceMotion.matches) {
      view.release = 60; view.gather = portrait ? 60 : -1; view.stars = 1; view.time = 7.3; view.scatter = 0;
      pointer.s = pointer.ts = 0;
    }
    push();
    field.warmUp();
  }

  function updateLoop() {
    const shouldRun = inView && !document.hidden && !reduceMotion.matches && !!ensureField();
    if (shouldRun && !running) {
      running = true;
      lastNow = performance.now();
      rafId = requestAnimationFrame(frame);
    } else if (!shouldRun && running) {
      running = false;
      cancelAnimationFrame(rafId);
    }
    if (!shouldRun && inView && reduceMotion.matches && ensureField()) still();
  }
  document.addEventListener('visibilitychange', updateLoop);
  onMedia(reduceMotion, updateLoop);

  /* ---------- The hero knows when it is on screen ---------- */
  function setTop(top) {
    if (!introDone) top = true; // the intro always owns the whole screen
    root.toggleAttribute('data-cine-top', top);
    if (themeMeta) themeMeta.setAttribute('content', top ? '#000000' : themeColor);
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      const en = entries[entries.length - 1];
      inView = en.isIntersecting;
      setTop(en.intersectionRatio >= 0.5);
      updateLoop();
    }, { threshold: [0, 0.5] }).observe(stage);
  } else {
    inView = true;
    setTop(false);
    updateLoop();
  }

  /* ---------- Letter metrics for the shared light band ---------- */
  function sheenMetrics(box, letters) {
    const w = box.offsetWidth;
    if (!w) return;
    box.style.setProperty('--ww', w + 'px');
    letters.forEach((c) => c.style.setProperty('--lx', (c.offsetLeft - box.offsetLeft) + 'px'));
  }
  function measure() {
    sheenMetrics(word, chars);
    sheenMetrics(name, nameChars);
    layoutField();
  }
  let builtSize = null; // stage size the running intro was laid out for
  if ('ResizeObserver' in window) {
    let resizeRaf = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        measure();
        if (field) { field.resize(); if (!running) still(); }
        // the intro was measured for the old size: jump to its end instead of animating from stale positions
        if (builtSize && !introDone && (Math.abs(stage.offsetWidth - builtSize.w) > 2 || Math.abs(stage.offsetHeight - builtSize.h) > 120)) {
          skipIntro();
        }
      });
    }).observe(stage);
  }
  measure();
  // the display font may arrive after the first measurement
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', measure);

  /* ---------- Pointer (mouse / pen only) ---------- */
  let pointerOn = introDone;
  window.addEventListener('pointermove', (e) => {
    if (!pointerOn || !inView || e.pointerType === 'touch') return;
    const h = stage.offsetHeight || window.innerHeight;
    pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.ty = 1 - ((e.clientY + window.scrollY) / h) * 2;
    pointer.ts = 1;
  }, { passive: true });
  document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) pointer.ts = 0; });
  window.addEventListener('blur', () => { pointer.ts = 0; });

  /* ---------- Phone menu ---------- */
  function setMenu(open) {
    nav.toggleAttribute('data-open', open);
    root.toggleAttribute('data-cine-menu', open);
    toggle.setAttribute('aria-expanded', String(open));
  }
  const menuOpen = () => nav.hasAttribute('data-open');
  toggle.addEventListener('click', () => setMenu(!menuOpen()));
  links.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menuOpen()) { setMenu(false); toggle.focus(); }
  });
  nav.addEventListener('focusout', (e) => {
    if (menuOpen() && e.relatedTarget && !nav.contains(e.relatedTarget)) setMenu(false);
  });
  onMedia(matchMedia('(min-width: 761px)'), (e) => { if (e.matches) setMenu(false); });

  /* ---------- Remember the scroll position for reloads (read in <head>) ---------- */
  window.addEventListener('pagehide', () => {
    try { sessionStorage.setItem('cine-y', String(Math.round(window.scrollY))); } catch (e) { /* private mode */ }
  });

  /* =======================================================
     Intro
     ======================================================= */
  const CLEAR = 'transform,transformOrigin,opacity,visibility,filter,willChange';
  let skipping = false;
  let held = false;       // seek() holds the intro at one moment
  let watchdog = 0;
  let waitTimer = 0;

  function finishIntro() {
    if (introDone) return;
    introDone = true;
    timelineOwnsAge = false;
    waiting = false;
    builtSize = null;
    clearTimeout(watchdog);
    clearTimeout(waitTimer);
    removeSkipListeners();
    cine.classList.remove('cine--preroll');
    root.setAttribute('data-intro', 'done');
    // (the light band, --sheen, stays where it ended: off the letters either way, and moving it would redraw them)
    if (gsap) gsap.set([glow, title, word, name, nav, meta, skipBtn, bang, bar, dot, ...metaItems, ...chars, ...nameChars, ...navItems], { clearProps: CLEAR });
    if (view.release < 0) view.release = 60;
    if (portrait && view.gather < 0) view.gather = 0;
    if (field) field.sample(); // in case the intro ended before the photo was sampled
    pointerOn = true;
    try { history.scrollRestoration = 'auto'; } catch (e) { /* ignore */ }
    setTop(true);
    if (!running) still();
  }

  // If anything goes wrong, never leave the visitor on a black screen
  function abortIntro() {
    if (tl) { tl.kill(); tl = null; }
    view.release = 60;
    view.gather = portrait ? 60 : -1;
    view.stars = 1;
    finishIntro();
  }

  function skipIntro() {
    if (introDone || skipping) return;
    if (!tl) { abortIntro(); return; }
    skipping = true;
    waiting = false;
    tl.pause();
    gsap.to(tl, { progress: 1, duration: 0.6, ease: 'power2.inOut', overwrite: true, onComplete: finishIntro });
  }

  const SKIP_KEYS = /^(Escape|Enter|Tab|ArrowDown|ArrowUp|PageDown|PageUp|Home|End| )$/;
  function onSkipKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!SKIP_KEYS.test(e.key) && e.key.length !== 1) return;
    // the page behind is not visible yet: keep its own shortcuts (r / R hot reload) quiet
    if (e.key.length === 1 && e.key !== ' ') e.stopPropagation();
    skipIntro();
  }
  const skipOpts = { capture: true, passive: true };
  function addSkipListeners() {
    window.addEventListener('keydown', onSkipKey, true);
    window.addEventListener('wheel', skipIntro, skipOpts);
    window.addEventListener('touchstart', skipIntro, skipOpts);
    window.addEventListener('pointerdown', skipIntro, skipOpts);
  }
  function removeSkipListeners() {
    window.removeEventListener('keydown', onSkipKey, true);
    window.removeEventListener('wheel', skipIntro, skipOpts);
    window.removeEventListener('touchstart', skipIntro, skipOpts);
    window.removeEventListener('pointerdown', skipIntro, skipOpts);
  }

  // repeatable pseudo-random numbers, so the letters tumble the same way every time
  const rand = (i, k) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };

  // the particle clocks at a given moment of the intro
  function syncView(now) {
    view.release = now >= T.release ? now - T.release : -1;
    view.gather = now >= T.gather && portrait ? now - T.gather : -1;
    view.stars = Math.min(1, Math.max(0, (now - T.gather - 1) / 1.5));
  }

  /* Pre-roll: browsers prepare (compile and rasterise) each new kind of drawing the first time it
     appears, which can stall a frame for a moment on a fresh visit. So before the first beat, every
     beat is drawn once at 1% opacity (invisible on black, see .cine--preroll), and the intro starts
     when frames come at full speed again. */
  const PREROLL = [0.4, 0.8, 1.5, 1.9, 2.3, 2.95, 3.45, 4.35, 5.0, 6.3];
  function preroll(t) {
    const frames = (n) => new Promise((r) => { const f = () => (--n > 0 ? requestAnimationFrame(f) : r()); requestAnimationFrame(f); });
    const live = () => tl === t && !introDone && !held;
    cine.classList.add('cine--preroll');
    document.dispatchEvent(new Event('cases:warm')); // js/main.js draws the case studies once too
    let chain = Promise.resolve();
    PREROLL.forEach((s) => {
      chain = chain.then(() => { if (live()) { t.time(s, true); syncView(s); } return frames(2); });
    });
    return chain.then(() => {
      if (!live()) return;
      t.time(0, true);
      syncView(0);
      cine.classList.remove('cine--preroll');
      // wait until four frames in a row arrive on time (at most 1.5 s)
      return new Promise((resolve) => {
        const start = performance.now();
        let last = start, good = 0;
        const tick = (now) => {
          good = now - last < 22 ? good + 1 : 0;
          last = now;
          if (good >= 4 || now - start > 1500) resolve(); else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    });
  }

  function buildIntro() {
    const W = stage.clientWidth, H = stage.clientHeight;
    builtSize = { w: stage.offsetWidth, h: stage.offsetHeight };

    // Natural geometry, measured before anything moves
    const font = title.offsetHeight;
    const sRect = stage.getBoundingClientRect();
    const tRect = title.getBoundingClientRect();
    const lift = (sRect.top + H / 2) - (tRect.top + tRect.height / 2); // moves the word to the middle of the screen
    const gLift = H / 2 - glow.offsetTop;
    const bRect = bar.getBoundingClientRect();
    const pivot = { x: bRect.left + bRect.width / 2, y: bRect.top + 0.636 * font }; // bottom of the bar
    const slots = nameChars.map((c) => { const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const wordW = word.offsetWidth;
    const portfW = chars[4].offsetLeft + chars[4].offsetWidth - chars[0].offsetLeft;
    const shift = (wordW - portfW) / 2;                         // centres PORTF while the rest is missing
    // The word keeps one size for the whole intro: scaling big text makes the browser redraw it
    // every frame (and on a fresh visit prepare new ways to draw it). Only the lone "!" is shown
    // larger, kept under the size where glyphs stop being cached as images (~250 px).
    const sBang = Math.max(1, Math.min(1.6, 245 / font));
    const sweepEase = gsap.parseEase('power1.inOut');

    view.release = -1;
    view.gather = -1;
    view.stars = 0;
    waiting = false;

    const t = gsap.timeline({
      paused: true,
      onComplete: finishIntro,
      // the particle field follows the timeline clock, so skipping or seeking keeps it in sync
      onUpdate() {
        const now = this.time();
        if (now >= T.gather && portrait === null && !skipping && !waiting) {
          // the photo is not ready yet: hold here (the particles keep floating) for up to 2 s
          this.pause();
          waiting = true;
          clearTimeout(waitTimer);
          waitTimer = setTimeout(() => { if (waiting) { waiting = false; this.play(); } }, 2000);
        }
        syncView(now);
      },
    });

    // 0. Pure black. The word waits in the middle of the screen; a soft glow breathes in
    t.set(title, { y: lift }, 0);
    t.set(bang, { scale: sBang }, 0);
    t.set(word, { x: shift }, 0);
    t.fromTo(glow, { y: gLift, opacity: 0, scale: 0.45 }, { opacity: 0.5, scale: 0.6, duration: 1.1, ease: 'power2.out' }, 0);
    t.fromTo(skipBtn, { opacity: 0 }, { opacity: 1, duration: 0.6, ease: 'power1.out' }, 0.6);

    // 1. The dot lights up, then the bar rises above it: "!"
    t.fromTo(dot, { opacity: 0, scale: 0 }, { opacity: 1, scale: 1, duration: 0.55, ease: 'back.out(2.2)' }, T.dot);
    t.fromTo(bar, { opacity: 0, scaleY: 0 }, { opacity: 1, scaleY: 1, duration: 0.5, ease: 'expo.out' }, T.bar);
    t.to(glow, { opacity: 0.85, scale: 0.72, duration: 0.6, ease: 'power2.out' }, T.bar);

    // 2. The bar tips over and sweeps across; the letters of the name tumble out of its tip
    t.to(bang, { scale: 1, duration: T.sweep - T.tip + 0.1, ease: 'power2.inOut' }, T.tip - 0.1);
    t.to(bar, { rotation: TIP[0], duration: T.sweep - T.tip, ease: 'power2.in' }, T.tip);
    t.to(bar, { rotation: TIP[1], duration: SWEEP, ease: 'power1.inOut' }, T.sweep);
    t.to(glow, { opacity: 1, scale: 0.9, duration: 0.6, ease: 'sine.inOut' }, T.sweep);
    nameChars.forEach((c, i) => {
      const at = T.sweep + 0.06 + i * ((SWEEP - 0.16) / (nameChars.length - 1));
      const deg = TIP[0] + (TIP[1] - TIP[0]) * sweepEase((at - T.sweep) / SWEEP);
      const a = deg * Math.PI / 180;
      const tip = { x: pivot.x + Math.sin(a) * 0.5 * font, y: pivot.y - Math.cos(a) * 0.5 * font };
      const sign = (k) => (rand(i, k) > 0.5 ? 1 : -1);
      t.fromTo(c, { x: tip.x - slots[i].x, y: tip.y - slots[i].y, scale: 0.15 },
        { x: 0, y: 0, scale: 1, duration: 0.8, ease: 'expo.out' }, at);
      t.fromTo(c, { rotationX: sign(1) * (140 + 120 * rand(i, 2)), rotationY: sign(3) * (60 + 100 * rand(i, 4)), rotation: deg + (rand(i, 5) - 0.5) * 60 },
        { rotationX: 0, rotationY: 0, rotation: 0, duration: 1.05, ease: 'power3.out' }, at);
      t.fromTo(c, { opacity: 0 }, { opacity: 1, duration: 0.12, ease: 'none' }, at);
    });
    const named = T.sweep + SWEEP;
    t.to(bar, { scaleY: 0, opacity: 0, duration: 0.3, ease: 'power2.in' }, named - 0.08);
    t.to(dot, { y: 0.3 * font, opacity: 0, duration: 0.4, ease: 'power2.in' }, named + 0.35);
    t.fromTo(name, { '--sheen': -1 }, { '--sheen': 1, duration: 0.9, ease: 'power2.inOut' }, named + 0.1);

    // 3. ABHOY flips, letter by letter, into PORTF...
    nameChars.forEach((c, i) => {
      const at = T.flip + i * 0.09;
      t.to(c, { rotationX: 90, opacity: 0, duration: 0.2, ease: 'power2.in' }, at);
      t.fromTo(chars[i], { rotationX: -90 }, { rotationX: 0, duration: 0.45, ease: 'back.out(1.6)' }, at + 0.18);
      t.fromTo(chars[i], { opacity: 0 }, { opacity: 1, duration: 0.05, ease: 'none' }, at + 0.18);
    });
    t.to(glow, { opacity: 0.8, scale: 0.8, duration: 0.6, ease: 'sine.inOut' }, T.flip);

    // ...and O, L, I, O join while the word slides back to the centre: PORTFOLIO
    for (let k = 5; k < chars.length; k++) {
      const at = T.grow + (k - 5) * 0.1;
      t.fromTo(chars[k], { rotationX: -90, y: 0.12 * font }, { rotationX: 0, y: 0, duration: 0.5, ease: 'back.out(1.4)' }, at);
      t.fromTo(chars[k], { opacity: 0 }, { opacity: 1, duration: 0.08, ease: 'none' }, at);
    }
    t.to(word, { x: 0, duration: 0.65, ease: 'power2.inOut' }, T.grow - 0.05);
    t.fromTo(word, { '--sheen': -1 }, { '--sheen': 1, duration: 1.0, ease: 'power2.inOut' }, T.grow + 0.45);

    // 4. The word settles low in the frame; the designation and buttons appear under it
    const settle = { duration: 0.85, ease: 'expo.inOut' };
    t.to(title, { y: 0, ...settle }, T.settle);
    t.to(glow, { y: 0, scale: 1, opacity: 0.75, ...settle }, T.settle);
    t.set(meta, { visibility: 'inherit', opacity: 1 }, T.settle + 0.45);
    t.fromTo(metaItems, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.8, ease: 'power3.out', stagger: 0.1 }, T.settle + 0.45);

    // 5. (particles: release at T.release, gather at T.gather, see onUpdate) Then the navigation
    t.to(skipBtn, { opacity: 0, duration: 0.35, ease: 'power1.out' }, T.nav - 0.2);
    t.set(nav, { visibility: 'inherit', opacity: 1 }, T.nav);
    t.fromTo(navItems, { opacity: 0, y: -12 }, { opacity: 1, y: 0, duration: 0.8, ease: 'power3.out', stagger: 0.06 }, T.nav);
    t.set({}, {}, T.end);

    return t;
  }

  function startIntro() {
    if (introDone) return;
    try {
      if (window.scrollY) window.scrollTo(0, 0);
      measure();
      ensureField();
      const t = tl = buildIntro();
      timelineOwnsAge = true;
      watchdog = setTimeout(abortIntro, (T.end + 10) * 1000);
      inView = true;
      updateLoop();
      preroll(t).then(() => {
        if (field) field.sample();
        if (introDone || tl !== t || held) return;
        addSkipListeners();
        skipBtn.addEventListener('click', skipIntro);
        t.play(0);
      }).catch(abortIntro);
    } catch (e) {
      abortIntro();
    }
  }

  // Start compiling the particle shader and loading the photo right away, in parallel with the fonts
  ensureField();
  if (introDone) {
    if (portrait === false) view.release = 60;
  } else if (!gsap || reduceMotion.matches) {
    abortIntro();
  } else {
    const fontsReady = (document.fonts && document.fonts.load)
      ? Promise.race([
        document.fonts.load('860 1em "Inter"').catch(() => {}),
        new Promise((r) => setTimeout(r, 1500)),
      ])
      : Promise.resolve();
    const whenVisible = () => new Promise((r) => {
      if (!document.hidden) { r(); return; }
      document.addEventListener('visibilitychange', function on() {
        if (!document.hidden) { document.removeEventListener('visibilitychange', on); r(); }
      });
    });
    // Finish the particle shader while the screen is still black (on slow GPUs this can take a
    // moment), then let one fresh frame through before the first beat
    const warm = () => new Promise((r) => {
      if (ensureField()) field.warmUp();
      requestAnimationFrame(() => requestAnimationFrame(r));
    });
    fontsReady.then(whenVisible).then(warm).then(startIntro);
  }

  /* ---------- Small API (handy from DevTools) ---------- */
  function rebuild() {
    if (tl) tl.kill();
    tl = null;
    skipping = false;
    held = false;
    cine.classList.remove('cine--preroll');
    introDone = false;
    pointerOn = false;
    pointer.ts = 0;
    root.setAttribute('data-intro', 'play');
    setTop(true);
  }
  window.Portfolio = Object.assign(window.Portfolio || {}, {
    cine: {
      skip: skipIntro,
      replay() {
        if (!gsap || reduceMotion.matches) return;
        rebuild();
        startIntro();
      },
      // jump to a moment of the intro (seconds) and hold there
      seek(seconds) {
        if (!gsap) return;
        if (!tl || introDone) {
          rebuild();
          measure();
          ensureField();
          tl = buildIntro();
        }
        held = true;
        cine.classList.remove('cine--preroll');
        clearTimeout(watchdog);
        removeSkipListeners();
        if (field) field.sample();
        timelineOwnsAge = true;
        if (running) { running = false; cancelAnimationFrame(rafId); }
        view.time = Math.max(0, seconds);
        tl.pause().time(Math.max(0, Math.min(seconds, tl.duration())), false);
        if (field) { push(); field.warmUp(); }
      },
      time: () => (tl ? tl.time() : -1),
    },
  });
})();
