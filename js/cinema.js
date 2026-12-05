/* =========================================================
   cinema.js: the small scripted effects of the Cinema skin
   (css/cinema.css does the rest, mostly with scroll-driven CSS).
   1. Headings flip in letter by letter when they scroll into view.
   2. Cards get a light that follows the cursor; project cards tilt.
   3. Primary buttons lean toward the cursor.
   Mouse and pen only, off with "reduce motion", and only while the
   Cinema skin is active. Without this file the page just shows its
   plain, finished state.
   ========================================================= */
(() => {
  'use strict';

  const root = document.documentElement;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const isCinema = () => root.dataset.platform === 'cinema' &&
    !root.hasAttribute('data-recruiter') && !document.getElementById('recruiter').checked;

  /* ---------- 1. Headings, letter by letter ---------- */
  const HEADINGS = '.section-head h2, .hero h1';
  let observer = null;

  function split(h) {
    if (h.classList.contains('is-split')) return;
    const text = h.textContent.replace(/\s+/g, ' ').trim();
    let i = 0;
    const out = document.createDocumentFragment();
    const addWord = (word) => {
      const w = document.createElement('span');
      w.className = 'w';
      w.setAttribute('aria-hidden', 'true');
      for (const ch of word) {
        const c = document.createElement('span');
        c.className = 'c';
        c.style.setProperty('--i', i++);
        c.textContent = ch;
        w.append(c);
      }
      out.append(w);
    };
    // text nodes become words of letters; an inline element (like <code>) flips in as one piece
    h.childNodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        node.textContent.split(/(\s+)/).forEach((part) => {
          if (!part) return;
          if (/^\s+$/.test(part)) out.append(' ');
          else addWord(part);
        });
      } else {
        const w = document.createElement('span');
        w.className = 'w';
        w.setAttribute('aria-hidden', 'true');
        const c = document.createElement('span');
        c.className = 'c c--code';
        c.style.setProperty('--i', i++);
        c.textContent = node.textContent;
        w.append(c);
        out.append(w);
      }
    });
    h.setAttribute('aria-label', text);
    h.replaceChildren(out);
    h.classList.add('is-split');
    if (observer) observer.observe(h);
    else h.classList.add('in');
  }

  function activate() {
    if (reduceMotion.matches || !isCinema()) return;
    if (!observer && 'IntersectionObserver' in window) {
      observer = new IntersectionObserver((entries) => {
        entries.forEach((en) => {
          if (!en.isIntersecting) return;
          en.target.classList.add('in');
          observer.unobserve(en.target);
        });
      }, { threshold: 0.35, rootMargin: '0px 0px -8% 0px' });
    }
    document.querySelectorAll(HEADINGS).forEach(split);
  }
  activate();
  document.addEventListener('platformchange', () => requestAnimationFrame(activate));

  /* ---------- 2 and 3. Spotlight, tilt, magnetic buttons ---------- */
  const SPOT = '.panel, .app-card, .role-card, .notif__inner, .stat, .skill-group, .track, .link-card, .contact__form, .fact, .frames-panel, .case__results div';
  const MAGNET = '.btn--primary, .cine__cta, .cine__round';
  let lastSpot = null, lastMagnet = null, pending = null, raf = 0;

  function leaveSpot(el) {
    el.style.setProperty('--spot', '0');
    el.style.removeProperty('--rx');
    el.style.removeProperty('--ry');
  }
  function leaveMagnet(el) { el.style.removeProperty('translate'); }

  function frame() {
    raf = 0;
    const e = pending;
    if (!e) return;
    const target = e.target.closest ? e.target : null;
    const spot = target && target.closest(SPOT);
    if (spot !== lastSpot) {
      if (lastSpot) leaveSpot(lastSpot);
      lastSpot = spot;
      if (spot) spot.style.setProperty('--spot', '1');
    }
    if (spot) {
      const r = spot.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      spot.style.setProperty('--mx', x.toFixed(0) + 'px');
      spot.style.setProperty('--my', y.toFixed(0) + 'px');
      if (!reduceMotion.matches && spot.classList.contains('app-card')) {
        spot.style.setProperty('--ry', ((x / r.width - 0.5) * 9).toFixed(2) + 'deg');
        spot.style.setProperty('--rx', ((0.5 - y / r.height) * 9).toFixed(2) + 'deg');
      }
    }
    const magnet = !reduceMotion.matches && target && target.closest(MAGNET);
    if (magnet !== lastMagnet) {
      if (lastMagnet) leaveMagnet(lastMagnet);
      lastMagnet = magnet || null;
    }
    if (magnet) {
      const r = magnet.getBoundingClientRect();
      const dx = Math.max(-9, Math.min(9, (e.clientX - (r.left + r.width / 2)) * 0.22));
      const dy = Math.max(-6, Math.min(6, (e.clientY - (r.top + r.height / 2)) * 0.22));
      magnet.style.translate = dx.toFixed(1) + 'px ' + dy.toFixed(1) + 'px';
    }
  }

  document.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || !isCinema()) return;
    pending = e;
    if (!raf) raf = requestAnimationFrame(frame);
  }, { passive: true });

  document.addEventListener('mouseout', (e) => {
    if (e.relatedTarget) return;
    pending = null;
    if (lastSpot) { leaveSpot(lastSpot); lastSpot = null; }
    if (lastMagnet) { leaveMagnet(lastMagnet); lastMagnet = null; }
  });
})();
