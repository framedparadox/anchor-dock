/* Arcade — the small runtime shared by the five games. No dependencies, no network.
   Best scores and the sound setting stay in localStorage on this device. */
(() => {
  'use strict';

  const M = window.Motion;
  const PREFIX = 'arcade:';
  const KEY_DIRS = {
    arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right',
    w: 'up', s: 'down', a: 'left', d: 'right',
  };
  const TAU = Math.PI * 2;
  const $ = (id) => document.getElementById(id);

  const store = {
    get(key, fallback = 0) {
      try {
        const raw = localStorage.getItem(PREFIX + key);
        const n = Number(raw);
        return raw === null || !Number.isFinite(n) ? fallback : n;
      } catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(PREFIX + key, String(value)); } catch (e) { /* private window */ }
    },
  };

  /* ---------- Colour: read from the CSS tokens, so canvases follow the theme ---------- */
  let palette = null;
  function colors() {
    if (!palette) {
      const css = getComputedStyle(document.documentElement);
      const v = (name) => css.getPropertyValue(name).trim();
      palette = {
        dark: css.colorScheme.includes('dark'),
        bg: v('--card'), paper: v('--paper-2'), ink: v('--ink'), ink2: v('--ink-2'), line: v('--hairline'),
        coral: v('--coral'), rose: v('--rose'), violet: v('--violet'), azure: v('--azure'), teal: v('--teal'),
        font: v('--font'),
      };
    }
    return palette;
  }
  const repaint = () => { palette = null; };
  new MutationObserver(repaint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', repaint);

  /* #rrggbb with an alpha, or mixed toward white (amount > 0) or black (amount < 0). */
  function alpha(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + Math.max(0, Math.min(1, a)).toFixed(3) + ')';
  }
  function shade(hex, amount) {
    const n = parseInt(hex.slice(1), 16);
    const to = amount > 0 ? 255 : 0;
    const k = Math.abs(amount);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => Math.round(x + (to - x) * k));
    return '#' + c.map((x) => x.toString(16).padStart(2, '0')).join('');
  }

  /* ---------- Canvas: a fixed logical size, drawn at the size it is shown ---------- */
  function canvas(el, w, h) {
    const ctx = el.getContext('2d');
    const view = {
      el, ctx, w, h,
      point(e) {
        const r = el.getBoundingClientRect();
        return { x: (e.clientX - r.left) * (w / r.width), y: (e.clientY - r.top) * (h / r.height) };
      },
    };
    const fit = () => {
      const shown = el.clientWidth || w;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const px = Math.round(shown * dpr);
      if (el.width === px) return;
      el.width = px;
      el.height = Math.round((px * h) / w);
      ctx.setTransform(px / w, 0, 0, px / w, 0, 0);
    };
    fit();
    if ('ResizeObserver' in window) new ResizeObserver(fit).observe(el);
    return view;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function circle(ctx, x, y, r, fill) {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0, r), 0, TAU);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  }
  /* A soft light: cheaper and smoother than shadowBlur. */
  function glow(ctx, x, y, r, hex, a) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, alpha(hex, a));
    g.addColorStop(1, alpha(hex, 0));
    circle(ctx, x, y, r, g);
  }
  /* A glossy ball lit from the upper left. */
  function orb(ctx, x, y, r, hex) {
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.1, x, y, r * 1.15);
    g.addColorStop(0, shade(hex, 0.55));
    g.addColorStop(0.5, hex);
    g.addColorStop(1, shade(hex, -0.28));
    circle(ctx, x, y, r, g);
  }

  /* requestAnimationFrame already pauses in hidden tabs; the clamp stops a jump on return. */
  function loop(frame) {
    let last = null;
    const tick = (now) => {
      const dt = last === null ? 0 : Math.min(0.05, (now - last) / 1000);
      last = now;
      frame(dt);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /* ---------- Particles, floating labels and a small camera shake ---------- */
  function effects() {
    let bits = [];
    let labels = [];
    let force = 0;
    return {
      burst(x, y, color, { count = 18, speed = 220, gravity = 0, size = 4, up = 0, life = 0.7 } = {}) {
        if (M.reduced()) return;
        for (let i = 0; i < count; i++) {
          const a = Math.random() * TAU;
          const v = speed * (0.35 + Math.random() * 0.65);
          bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - up, gravity, size: size * (0.5 + Math.random()), color: Array.isArray(color) ? color[i % color.length] : color, age: 0, life: life * (0.6 + Math.random() * 0.7) });
        }
      },
      label(x, y, text, color) { labels.push({ x, y, text, color, age: 0 }); },
      shake(amount) { if (!M.reduced()) force = Math.max(force, amount); },
      clear() { bits = []; labels = []; force = 0; },
      /* Call before drawing the scene, inside save()/restore(). */
      offset(ctx) { if (force > 0.2) ctx.translate((Math.random() - 0.5) * force, (Math.random() - 0.5) * force); },
      step(dt) {
        force *= Math.pow(0.001, dt);
        bits = bits.filter((p) => (p.age += dt) < p.life);
        bits.forEach((p) => { p.vy += p.gravity * dt; p.vx *= 1 - 1.6 * dt; p.vy *= 1 - 1.6 * dt; p.x += p.vx * dt; p.y += p.vy * dt; });
        labels = labels.filter((l) => (l.age += dt) < 1.1);
      },
      draw(ctx) {
        bits.forEach((p) => { const k = 1 - p.age / p.life; circle(ctx, p.x, p.y, (p.size * k) / 1.4 + 0.4, alpha(p.color, k)); });
        const c = colors();
        labels.forEach((l) => {
          const k = l.age / 1.1;
          const pop = M.reduced() ? 1 : 1 + 0.25 * Math.max(0, 1 - l.age * 6);
          ctx.save();
          ctx.globalAlpha = Math.min(1, (1 - k) * 2);
          ctx.translate(l.x, l.y - k * 34);
          ctx.scale(pop, pop);
          ctx.font = '700 22px ' + c.font;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = l.color || c.ink;
          ctx.fillText(l.text, 0, 0);
          ctx.restore();
        });
      },
    };
  }

  /* ---------- Sound and touch feedback: short synthesised tones, no files ---------- */
  let audio = null;
  let muted = store.get('sound', 1) === 0;
  function tone(freq, { at = 0, length = 0.12, type = 'sine', volume = 0.07, slide = 0 } = {}) {
    if (!audio) return;
    const t = audio.currentTime + at;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + length);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }
  const SOUNDS = {
    tap: () => tone(520, { length: 0.07, volume: 0.05 }),
    move: () => tone(340, { length: 0.06, type: 'triangle', volume: 0.04 }),
    tick: () => tone(1250, { length: 0.035, type: 'triangle', volume: 0.035 }),
    bump: () => tone(130, { length: 0.14, type: 'triangle', volume: 0.09, slide: -50 }),
    ping: () => { tone(880, { length: 0.55, slide: -240, volume: 0.06 }); tone(880, { at: 0.18, length: 0.4, volume: 0.02, slide: -240 }); },
    drop: () => tone(420, { length: 0.3, slide: -260, volume: 0.05 }),
    splash: () => { tone(180, { length: 0.25, type: 'sawtooth', volume: 0.025, slide: -120 }); },
    good: () => { tone(660, { length: 0.14 }); tone(990, { at: 0.08, length: 0.2 }); },
    win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, { at: i * 0.085, length: 0.3, volume: 0.06 })),
    lose: () => [392, 311, 233].forEach((f, i) => tone(f, { at: i * 0.13, length: 0.3, type: 'triangle', volume: 0.06 })),
  };
  function unlockAudio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx || muted) return;
    try {
      if (!audio) audio = new Ctx();
      if (audio.state === 'suspended') audio.resume();
    } catch (e) { audio = null; }
  }
  ['pointerdown', 'keydown'].forEach((type) => document.addEventListener(type, unlockAudio, { capture: true, passive: true }));
  const sound = (name) => { if (!muted && audio) SOUNDS[name](); };
  const haptic = (pattern) => { if (navigator.vibrate && !muted) try { navigator.vibrate(pattern); } catch (e) { /* not allowed */ } };

  const soundButton = $('sound');
  function showSound() {
    if (!soundButton) return;
    soundButton.setAttribute('aria-pressed', String(!muted));
    soundButton.setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off');
    soundButton.title = soundButton.getAttribute('aria-label');
  }
  if (soundButton) {
    soundButton.addEventListener('click', () => {
      muted = !muted;
      store.set('sound', muted ? 0 : 1);
      showSound();
      unlockAudio();
      sound('good');
    });
    showSound();
  }

  /* True when a key press belongs to the page (a form field, or a button's own Space/Enter). */
  function keyIsForPage(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return true;
    if (document.documentElement.classList.contains('menu-open')) return true;
    const t = e.target;
    if (!t || !t.closest) return false;
    if (t.closest('input, textarea, select')) return true;
    return (e.key === ' ' || e.key === 'Enter') && Boolean(t.closest('a, button, summary'));
  }

  /* Arrow keys and WASD, taps, and swipes. A long drag keeps stepping, so the
     piece follows the finger instead of waiting for it to lift. */
  function controls(el, { direction, tap, key }) {
    document.addEventListener('keydown', (e) => {
      if (keyIsForPage(e)) return;
      const dir = KEY_DIRS[e.key.toLowerCase()];
      if (dir && direction) { e.preventDefault(); direction(dir); return; }
      if (key) key(e);
    });
    let start = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      start = { x: e.clientX, y: e.clientY, stepped: false };
    });
    el.addEventListener('pointermove', (e) => {
      if (!start || !direction) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      const need = start.stepped ? 44 : 22;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < need) return;
      direction(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
      start = { x: e.clientX, y: e.clientY, stepped: true };
    });
    el.addEventListener('pointercancel', () => { start = null; });
    el.addEventListener('pointerup', (e) => {
      if (start && !start.stepped && tap) tap(e);
      start = null;
    });
  }

  /* ---------- The card laid over the board before, between and after rounds ---------- */
  let overlayAction = null;
  let focusTimer = 0;
  let hideTimer = 0;
  function overlay({ title, text, button, stats = [], badge = '' }, action) {
    const root = $('overlay');
    clearTimeout(hideTimer);
    clearTimeout(focusTimer);
    $('ov-title').textContent = title;
    $('ov-text').textContent = text;
    $('ov-btn').textContent = button;
    $('ov-badge').textContent = badge;
    $('ov-badge').hidden = !badge;
    const list = $('ov-stats');
    list.textContent = '';
    stats.forEach(([label, value]) => {
      const item = document.createElement('div');
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = label;
      dd.textContent = String(value);
      item.append(dt, dd);
      list.appendChild(item);
    });
    list.hidden = !stats.length;
    root.classList.remove('is-leaving');
    root.hidden = false;
    overlayAction = action;
    say([title, badge, text, stats.map((s) => s.join(' ')).join(', ')].filter(Boolean).join('. '));
    // Delayed so the key press that ended the round cannot also press the button.
    focusTimer = setTimeout(() => $('ov-btn').focus({ preventScroll: true }), 350);
  }
  function hideOverlay() {
    const root = $('overlay');
    clearTimeout(focusTimer);
    root.classList.add('is-leaving');
    hideTimer = setTimeout(() => { root.hidden = true; root.classList.remove('is-leaving'); }, M.reduced() ? 0 : 220);
  }
  $('ov-btn').addEventListener('click', () => {
    if ($('overlay').classList.contains('is-leaving')) return;
    hideOverlay();
    $('board').focus({ preventScroll: true });
    sound('tap');
    if (overlayAction) overlayAction();
  });

  function say(text) { $('game-status').textContent = text; }
  /* Write a statistic, with a small pop when it changes. */
  function stat(id, value) {
    const el = $(id);
    const next = String(value);
    if (!el || el.textContent === next) return;
    el.textContent = next;
    if (el.animate && !M.reduced()) el.animate([{ transform: 'scale(1.28)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }
  const rand = (n) => Math.floor(Math.random() * n);

  // Bring the board into view when a round starts on a short screen.
  $('ov-btn').addEventListener('click', () => {
    const box = $('console').getBoundingClientRect();
    if (box.bottom > window.innerHeight || box.top < 52) $('console').scrollIntoView({ block: 'nearest', behavior: M.reduced() ? 'auto' : 'smooth' });
  });

  // Keep the current game visible in the switcher on narrow screens.
  const here = document.querySelector('.switcher [aria-current="page"]');
  if (here) here.parentElement.scrollLeft = here.offsetLeft - (here.parentElement.clientWidth - here.offsetWidth) / 2;

  window.Arcade = { $, store, colors, alpha, shade, canvas, roundRect, circle, glow, orb, loop, effects, sound, haptic, controls, keyIsForPage, overlay, hideOverlay, say, stat, rand };
})();
