/* =========================================================
   cinematic.js: the black landing hero at the top of the page.
   1. Intro timeline (GSAP): black -> glow -> "!" -> PORTFOLIO
      -> particle burst -> zoom-out into the hero.
   2. Drives the WebGL particle field (js/cine-particles.js).
   3. Hero behaviour: phone menu, pointer interaction, pausing
      when off-screen, hiding the platform chrome at the top.
   Every part is optional: if this file or GSAP fails to load,
   the hero simply shows in its final state (see css/cinematic.css).
   ========================================================= */
(() => {
  'use strict';

  const root = document.documentElement;
  const cine = document.querySelector('.cine');
  if (!cine) return;

  const $ = (s) => cine.querySelector(s);
  const stage = $('.cine__stage');
  const canvas = $('.cine__fx');
  const glow = $('.cine__glow');
  const bang = $('.cine__bang');
  const nav = $('.cine__nav');
  const toggle = $('.cine__toggle');
  const links = $('.cine__links');
  const title = $('.cine__title');
  const word = $('.cine__word');
  const chars = [...cine.querySelectorAll('.cine__ch')];
  const role = $('.cine__role');
  const cta = $('.cine__cta');
  const meta = $('.cine__meta');
  const scrollCue = $('.cine__scroll');
  const skipBtn = $('.cine__skip');
  const navItems = [...nav.querySelectorAll('.cine__brand, .cine__toggle, .cine__links li')];

  const gsap = window.gsap;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const onMedia = (mq, fn) => (mq.addEventListener ? mq.addEventListener('change', fn) : mq.addListener(fn));
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const themeColor = themeMeta ? themeMeta.getAttribute('content') : '';

  // Tells the failsafe in <head> that this script is alive
  window.__cineBooted = true;

  /* ---------- Timing of the intro (seconds) ---------- */
  const T = { bang: 0.3, detonate: 1.7, reveal: 3.15, end: 4.7 };
  const ZOOM_TIME = T.end - T.reveal - 0.1;
  const INTRO_SCALE = 1.12; // how much larger the word is before the zoom-out

  let introDone = root.getAttribute('data-intro') !== 'play';

  /* ---------- State shared by the timeline and the particle field ---------- */
  const view = {
    age: introDone ? 60 : -1, // seconds since the burst (-1: not yet, 60: long settled)
    zoom: introDone ? 1 : 0,  // 0 = intro camera, 1 = hero camera
    time: 0,                  // ambient clock
  };
  const pointer = { x: 0, y: 0, s: 0, tx: 0, ty: 0, ts: 0 };
  let field = null;         // particle field (WebGL), created lazily
  let fieldTried = false;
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
      const f = window.createCineParticles(canvas, {});
      field = f && f.ok ? f : null;
    } catch (e) {
      field = null;
    }
    return field;
  }

  function draw() {
    if (!field) return;
    field.setAge(view.age);
    field.setTime(view.time);
    field.setZoom(view.zoom);
    field.setIntensity(1);
    field.setPointer(pointer.x, pointer.y, pointer.s);
    field.render();
  }

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    view.time += dt;
    if (!timelineOwnsAge && view.age >= 0) view.age += dt;
    // the pointer eases toward its target, so the field reacts with a little inertia
    const k = 1 - Math.exp(-dt * 5);
    pointer.x += (pointer.tx - pointer.x) * k;
    pointer.y += (pointer.ty - pointer.y) * k;
    pointer.s += (pointer.ts - pointer.s) * (1 - Math.exp(-dt * 2.5));
    draw();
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
    // Reduced motion: one still frame of the settled star field, no animation
    if (!shouldRun && inView && reduceMotion.matches && ensureField()) {
      view.age = 60; view.zoom = 1; view.time = 7.3;
      pointer.s = pointer.ts = 0;
      draw();
    }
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
  function measure() {
    const w = word.offsetWidth;
    if (!w) return;
    word.style.setProperty('--ww', w + 'px');
    const x0 = word.offsetLeft;
    chars.forEach((c) => c.style.setProperty('--lx', (c.offsetLeft - x0) + 'px'));
  }
  let builtSize = null; // stage size the running intro was laid out for
  if ('ResizeObserver' in window) {
    let resizeRaf = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        measure();
        if (field) { field.resize(); if (!running) draw(); }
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
  let watchdog = 0;

  function finishIntro() {
    if (introDone) return;
    introDone = true;
    timelineOwnsAge = false;
    builtSize = null;
    clearTimeout(watchdog);
    removeSkipListeners();
    root.setAttribute('data-intro', 'done');
    if (gsap) {
      gsap.set([glow, title, nav, meta, role, cta, scrollCue, skipBtn, bang, ...chars, ...navItems], { clearProps: CLEAR });
      gsap.set([word, bang, ...chars], { clearProps: '--sheen,--cine-blur' });
    }
    if (view.age < 0) view.age = 60;
    view.zoom = 1;
    pointerOn = true;
    try { history.scrollRestoration = 'auto'; } catch (e) { /* ignore */ }
    setTop(true);
  }

  // If anything goes wrong, never leave the visitor on a black screen
  function abortIntro() {
    if (tl) { tl.kill(); tl = null; }
    view.age = 60;
    finishIntro();
  }

  function skipIntro() {
    if (introDone || skipping) return;
    if (!tl) { abortIntro(); return; }
    skipping = true;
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

  function buildIntro() {
    const fine = matchMedia('(pointer: fine)').matches && window.innerWidth > 760;
    const blur = fine ? 12 : 0; // blur is costly on phones
    const sRect = stage.getBoundingClientRect();
    const cx = sRect.width / 2, cy = sRect.height / 2;
    builtSize = { w: stage.offsetWidth, h: stage.offsetHeight };

    // everything zooms out around the centre of the screen, like one camera move
    const originOf = (el) => {
      const r = el.getBoundingClientRect();
      return (cx - (r.left - sRect.left)) + 'px ' + (cy - (r.top - sRect.top)) + 'px';
    };
    const wRect = word.getBoundingClientRect();
    const wordCx = wRect.left + wRect.width / 2;
    const offsets = chars.map((c) => {
      const r = c.getBoundingClientRect();
      return wordCx - (r.left + r.width / 2);
    });
    const zoomEase = gsap.parseEase('expo.inOut');

    view.age = -1;
    view.zoom = 0;

    const t = gsap.timeline({
      paused: true,
      onComplete: finishIntro,
      // the particle field follows the timeline clock, so skipping or seeking keeps it in sync
      onUpdate() {
        const now = this.time();
        view.age = now >= T.detonate ? now - T.detonate : -1;
        view.zoom = zoomEase(Math.min(1, Math.max(0, (now - T.reveal) / ZOOM_TIME)));
      },
    });

    // 0. A soft glow breathes in on pure black
    t.fromTo(glow, { opacity: 0, scale: 0.5 }, { opacity: 0.7, scale: 0.85, duration: 1.4, ease: 'power2.out' }, 0);
    t.fromTo(skipBtn, { opacity: 0 }, { opacity: 1, duration: 0.6, ease: 'power1.out' }, 0.5);

    // 1. The exclamation mark arrives
    t.fromTo(bang, { opacity: 0 }, { opacity: 1, duration: 0.55, ease: 'power2.out' }, T.bang);
    t.fromTo(bang, { scale: 0.6, '--cine-blur': (blur ? 16 : 0) + 'px' }, { scale: 1.04, '--cine-blur': '0px', duration: 1.2, ease: 'expo.out' }, T.bang);

    // 2. Anticipation, then the "!" detonates into the word
    t.to(glow, { opacity: 0.95, scale: 0.92, duration: 0.35, ease: 'sine.inOut' }, T.detonate - 0.4);
    t.to(bang, { scale: 0.86, duration: 0.22, ease: 'power2.in' }, T.detonate - 0.22);
    t.to(bang, { scaleY: 2.7, scaleX: 0.42, opacity: 0, '--cine-blur': (blur ? 14 : 0) + 'px', duration: 0.34, ease: 'power2.out' }, T.detonate);
    t.to(glow, { scale: 2.2, duration: 1.2, ease: 'expo.out' }, T.detonate);
    t.to(glow, { opacity: 0.5, duration: 1.3, ease: 'power2.out' }, T.detonate + 0.12);

    t.fromTo(title, { scale: 1.03 }, { scale: INTRO_SCALE, duration: T.reveal - T.detonate, ease: 'power2.out' }, T.detonate);
    t.fromTo(chars,
      { x: (i) => offsets[i] * 0.9, scale: 0.35, opacity: 0, '--cine-blur': blur + 'px' },
      { x: 0, scale: 1, opacity: 1, '--cine-blur': '0px', duration: 1.05, ease: 'expo.out', stagger: { each: 0.035, from: 'center' } },
      T.detonate + 0.02);
    t.fromTo(word, { '--sheen': -1 }, { '--sheen': 1, duration: 1.15, ease: 'power2.inOut' }, T.detonate + 0.7);

    // 3. Zoom out: the site appears around the word
    const zoomOut = { duration: ZOOM_TIME, ease: 'expo.inOut' };
    t.to(title, { scale: 1, ...zoomOut }, T.reveal);
    t.to(glow, { scale: 1, opacity: 0.8, ...zoomOut }, T.reveal);
    [nav, meta].forEach((el) => {
      t.fromTo(el, { scale: INTRO_SCALE, transformOrigin: originOf(el) }, { scale: 1, ...zoomOut }, T.reveal);
    });
    t.set([nav, meta, scrollCue], { visibility: 'inherit' }, T.reveal);
    t.fromTo(nav, { opacity: 0 }, { opacity: 1, duration: 0.05 }, T.reveal);
    t.fromTo(navItems, { opacity: 0, y: -14 }, { opacity: 1, y: 0, duration: 0.9, ease: 'power3.out', stagger: 0.05 }, T.reveal + 0.45);
    t.fromTo(meta, { opacity: 0 }, { opacity: 1, duration: 0.05 }, T.reveal);
    t.fromTo([role, cta], { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.9, ease: 'power3.out', stagger: 0.1 }, T.reveal + 0.6);
    t.fromTo(scrollCue, { opacity: 0 }, { opacity: 1, duration: 0.7, ease: 'power1.out' }, T.end - 0.75);
    t.to(skipBtn, { opacity: 0, duration: 0.35, ease: 'power1.out' }, T.reveal + 0.2);

    return t;
  }

  function startIntro() {
    if (introDone) return;
    try {
      if (window.scrollY) window.scrollTo(0, 0);
      measure();
      if (ensureField() && field.warmUp) field.warmUp();
      tl = buildIntro();
      timelineOwnsAge = true;
      addSkipListeners();
      skipBtn.addEventListener('click', skipIntro);
      watchdog = setTimeout(abortIntro, (T.end + 8) * 1000);
      inView = true;
      updateLoop();
      tl.play(0);
    } catch (e) {
      abortIntro();
    }
  }

  if (!introDone && (!gsap || reduceMotion.matches)) {
    abortIntro();
  } else if (!introDone) {
    const fontsReady = (document.fonts && document.fonts.load)
      ? Promise.race([
        document.fonts.load('900 1em "Montserrat"').catch(() => {}),
        new Promise((r) => setTimeout(r, 1500)),
      ])
      : Promise.resolve();
    const whenVisible = () => new Promise((r) => {
      if (!document.hidden) { r(); return; }
      document.addEventListener('visibilitychange', function on() {
        if (!document.hidden) { document.removeEventListener('visibilitychange', on); r(); }
      });
    });
    fontsReady.then(whenVisible).then(() => requestAnimationFrame(startIntro));
  }

  /* ---------- Small API (handy from DevTools) ---------- */
  function rebuild() {
    if (tl) tl.kill();
    skipping = false;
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
        clearTimeout(watchdog);
        removeSkipListeners();
        timelineOwnsAge = true;
        if (running) { running = false; cancelAnimationFrame(rafId); }
        view.time = Math.max(0, seconds);
        tl.pause().time(Math.max(0, Math.min(seconds, tl.duration())), false);
        draw();
      },
      time: () => (tl ? tl.time() : -1),
    },
  });
})();
