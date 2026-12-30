/* Breach — the one-button game on the 404 page. A buoy drifts along the waterline: hold to
   dive, let go and its buoyancy throws it back up, high enough to leap if it dived deep.
   No dependencies, no network. The best distance stays in localStorage on this device. */
(() => {
  'use strict';

  /* ---------- The rules, with nothing from the page in them ----------
     y is measured from the waterline: positive is under water, negative is in the air. */
  const R = 13;           // the buoy
  const PLAYER_X = 120;
  const FLOOR = 112;      // as deep as it can dive
  const KINDS = {
    //          top   bottom  width   how to pass it
    rock:  { top: -24,  bottom: 150, w: 30, tip: 'Leap' },     // stands on the seabed: jump it
    pier:  { top: -170, bottom: 18,  w: 46, tip: 'Dive' },     // hangs from above: go under
    reef:  { top: 46,   bottom: 150, w: 72, tip: 'Float' },    // grows from below: stay up
  };

  function create() {
    return { y: 0, vy: 0, distance: 0, things: [], next: 420, count: 0, over: false };
  }

  /* How fast the world comes. Slower on a narrow screen, where less of it is in view. */
  function speed(s, width) {
    const room = Math.max(0.62, Math.min(1, (width - 100) / 600));
    return Math.min(380, 190 + s.distance * 0.035) * room;
  }

  function move(s, holding, dt) {
    if (s.y >= 0) {
      s.vy += (holding ? 1500 : -1700) * dt;
      s.vy *= Math.exp(-2 * dt);
    } else {
      s.vy += (holding ? 2800 : 1500) * dt;
    }
    s.y += s.vy * dt;
    if (s.y > FLOOR) { s.y = FLOOR; s.vy = Math.min(0, s.vy); }
    // Settle instead of jittering about the surface.
    if (!holding && Math.abs(s.y) < 3 && Math.abs(s.vy) < 60) { s.y = 0; s.vy = 0; }
  }

  function hits(s, t) {
    const k = KINDS[t.kind];
    const nx = Math.max(t.x, Math.min(PLAYER_X, t.x + k.w));
    const ny = Math.max(k.top, Math.min(s.y, k.bottom));
    return (PLAYER_X - nx) ** 2 + (s.y - ny) ** 2 < (R - 2) ** 2;
  }

  function step(s, holding, dt, width, random = Math.random) {
    if (s.over) return;
    const v = speed(s, width);
    move(s, holding, dt);
    s.distance += v * dt;
    s.things.forEach((t) => { t.x -= v * dt; });
    s.things = s.things.filter((t) => t.x + KINDS[t.kind].w > -20);

    s.next -= v * dt;
    if (s.next <= 0) {
      // The first three teach one move each; after that, any of them.
      const order = ['pier', 'rock', 'reef'];
      const kind = s.count < order.length ? order[s.count] : order[Math.floor(random() * order.length)];
      s.things.push({ kind, x: width + 20, tip: s.count < order.length });
      s.count += 1;
      // A gap measured in time, so there is always room to get ready, at any speed.
      s.next = v * (1.35 + random() * 0.7) + KINDS[kind].w;
    }
    if (s.things.some((t) => hits(s, t))) s.over = true;
  }

  const Breach = { create, step, speed, KINDS, PLAYER_X, FLOOR, R };
  if (typeof document === 'undefined') { module.exports = Breach; return; }

  /* ---------- The page ---------- */
  const canvas = document.getElementById('breach');
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d');
  const status = document.getElementById('breach-status');
  const card = canvas.closest('.breach');
  card.hidden = false;

  const H = 320;
  const WATER = 172;
  const KEY = 'appsite-404-best';
  let width = 800;
  let state = create();
  let mode = 'ready';     // ready, running, paused, over
  let holding = false;
  let overAt = 0;
  let last = null;
  let frame = 0;
  let best = 0;
  try { best = Number(localStorage.getItem(KEY)) || 0; } catch (e) { /* private window */ }

  let c = null;
  function colors() {
    const css = getComputedStyle(document.documentElement);
    const v = (name) => css.getPropertyValue(name).trim();
    c = { card: v('--card'), ink: v('--ink'), ink2: v('--ink-2'), azure: v('--azure'), teal: v('--teal'), coral: v('--coral'), violet: v('--violet'), font: v('--font') };
  }
  function recolor() { colors(); draw(); }
  new MutationObserver(recolor).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', recolor);

  function fit() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    width = (w / h) * H;
    ctx.setTransform(canvas.height / H, 0, 0, canvas.height / H, 0, 0);
    draw();
  }

  function box(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
  }

  function waterline(offset, amplitude) {
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= width + 12; x += 12) {
      ctx.lineTo(x, WATER + Math.sin((x + offset) / 46) * amplitude);
    }
    ctx.lineTo(width + 12, H);
    ctx.closePath();
  }

  function text(value, x, y, size, color, align = 'center', weight = 600) {
    ctx.font = weight + ' ' + size + 'px ' + c.font;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw() {
    if (!c) return;
    ctx.fillStyle = c.card;
    ctx.fillRect(0, 0, width, H);

    ctx.globalAlpha = 0.16;
    ctx.fillStyle = c.azure;
    waterline(state.distance, 3);
    ctx.fill();
    ctx.globalAlpha = 1;

    state.things.forEach((t) => {
      const k = KINDS[t.kind];
      if (t.kind === 'pier') {
        ctx.fillStyle = c.violet;
        box(t.x + k.w / 2 - 6, -10, 12, WATER - 20, 4);
        box(t.x, WATER - 36, k.w, 36 + k.bottom, 9);
      } else if (t.kind === 'rock') {
        ctx.fillStyle = c.coral;
        box(t.x, WATER + k.top, k.w, H, 13);
      } else {
        ctx.fillStyle = c.teal;
        box(t.x, WATER + k.top, 26, H, 12);
        box(t.x + 22, WATER + k.top + 18, 26, H, 12);
        box(t.x + 46, WATER + k.top + 6, 26, H, 12);
      }
      // The pier's hint sits under it, where the buoy has to go.
      const tipY = t.kind === 'pier' ? WATER + 44 : t.kind === 'reef' ? WATER - 26 : WATER - 58;
      if (t.tip) text(k.tip, t.x + k.w / 2, tipY, 14, c.ink2);
    });

    // The buoy: a ball with a stripe and a small mast, tilting with its motion.
    ctx.save();
    ctx.translate(PLAYER_X, WATER + state.y);
    ctx.rotate(Math.max(-0.6, Math.min(0.6, state.vy / 700)));
    ctx.fillStyle = c.ink;
    ctx.fillRect(-1.5, -R - 9, 3, 10);
    ctx.fillStyle = c.coral;
    box(1, -R - 9, 9, 6, 2);
    ctx.fillStyle = c.azure;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillRect(-R + 1, -2.5, 2 * R - 2, 5);
    ctx.restore();

    const metres = Math.floor(state.distance / 10);
    text(metres + ' m', width - 16, 24, 20, c.ink, 'right', 700);
    if (best) text('Best ' + best + ' m', width - 16, 46, 12, c.ink2, 'right');

    if (mode === 'running') return;
    const title = mode === 'over' ? metres + ' m' : mode === 'paused' ? 'Paused' : 'Breach';
    const line = mode === 'over' ? 'Press to go again' : mode === 'paused' ? 'Press to carry on' : 'Hold to dive. Let go to leap.';
    text(title, width / 2, 74, 30, c.ink, 'center', 700);
    text(line, width / 2, 104, 15, c.ink2);
  }

  function tick(now) {
    if (mode !== 'running') return;
    const dt = last === null ? 0 : Math.min(0.05, (now - last) / 1000);
    last = now;
    // Small steps, so a slow frame cannot carry the buoy through an obstacle.
    for (let left = dt; left > 0; left -= 1 / 120) step(state, holding, Math.min(left, 1 / 120), width);
    if (state.over) end(now);
    draw();
    if (mode === 'running') frame = requestAnimationFrame(tick);
  }

  function run() {
    mode = 'running';
    last = null;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(tick);
  }

  function end(now) {
    mode = 'over';
    overAt = now;
    holding = false;
    const metres = Math.floor(state.distance / 10);
    if (metres > best) {
      best = metres;
      try { localStorage.setItem(KEY, String(best)); } catch (e) { /* private window */ }
    }
    status.textContent = 'Run over at ' + metres + ' metres. Best ' + best + ' metres.';
  }

  function pause() {
    holding = false;
    if (mode !== 'running') return;
    mode = 'paused';
    cancelAnimationFrame(frame);
    draw();
  }

  function press() {
    if (mode === 'over') {
      // A beat, so the press that was steering does not throw away the result.
      if (performance.now() - overAt < 500) return;
      state = create();
    }
    holding = true;
    if (mode !== 'running') {
      status.textContent = '';
      run();
    }
  }
  const release = () => { holding = false; };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    press();
  });
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  const isDiveKey = (e) => e.code === 'Space' || e.code === 'ArrowDown';
  document.addEventListener('keydown', (e) => {
    if (!isDiveKey(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    // Leave Space to links and buttons, and the whole keyboard to an open menu.
    if (e.target.closest && e.target.closest('a, button, input, textarea, select')) return;
    if (document.documentElement.classList.contains('menu-open')) return;
    e.preventDefault();
    if (!e.repeat) press();
  });
  document.addEventListener('keyup', (e) => { if (isDiveKey(e)) release(); });

  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  colors();
  fit();
  if ('ResizeObserver' in window) new ResizeObserver(fit).observe(canvas);
})();
