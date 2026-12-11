/* =========================================================
   showcase.js: the feature spotlight in the case studies.
   The active screen stands in front, its neighbours fan out behind. Pick a feature from the list, tap a side
   phone or swipe the stage; with motion allowed it moves on by itself when the progress line fills.
   ========================================================= */
(() => {
  'use strict';

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  document.querySelectorAll('[data-showcase]').forEach((box) => {
    const stage = box.querySelector('.showcase__stage');
    const phones = [...box.querySelectorAll('.showcase__phone')];
    const items = [...box.querySelectorAll('.showcase__item')];
    const n = phones.length;
    let active = 0;

    function show(index) {
      active = (index + n) % n;
      phones.forEach((phone, k) => {
        // shortest way round, so the last screen sits to the left of the first
        let o = k - active;
        if (o > n / 2) o -= n;
        if (o < -n / 2) o += n;
        phone.style.setProperty('--o', o);
        phone.style.setProperty('--ao', Math.abs(o));
        phone.classList.toggle('is-active', o === 0);
        phone.classList.toggle('is-far', Math.abs(o) > 1);
        phone.setAttribute('aria-hidden', String(o !== 0));
      });
      items.forEach((item, k) => {
        item.setAttribute('aria-pressed', String(k === active));
        const bar = item.querySelector('.showcase__bar');
        bar.style.animation = 'none';
        void bar.offsetWidth; // restart the progress line
        bar.style.animation = '';
      });
    }

    items.forEach((item, k) => item.addEventListener('click', () => show(k)));

    let startX = null;
    let swiped = false;
    stage.addEventListener('pointerdown', (e) => { startX = e.clientX; swiped = false; });
    stage.addEventListener('pointerup', (e) => {
      if (startX === null) return;
      const dx = e.clientX - startX;
      startX = null;
      if (Math.abs(dx) > 40) { swiped = true; show(active + (dx < 0 ? 1 : -1)); }
    });
    stage.addEventListener('pointercancel', () => { startX = null; });
    phones.forEach((phone, k) => phone.addEventListener('click', () => {
      if (swiped) { swiped = false; return; }
      if (k !== active) show(k);
    }));

    box.addEventListener('animationend', (e) => {
      if (e.animationName === 'showcase-fill') show(active + 1);
    });

    const setPlaying = () => box.classList.toggle('is-playing', !reduceMotion.matches);
    setPlaying();
    reduceMotion.addEventListener('change', setPlaying);

    box.classList.add('is-ready');
    show(0);
  });
})();
