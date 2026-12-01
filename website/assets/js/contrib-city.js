/* A year of contributions, drawn on a 2D canvas as a calendar that stands up
   into a skyline. Colours come from the theme tokens. Motion is spring based, so
   switching view or dragging can interrupt it at any point, and nothing is
   redrawn once it settles.

   assets/data/github-contributions.json is a static snapshot: GitHub offers no
   contribution calendar a browser on another origin can read. */
(() => {
  'use strict';

  const root = document.getElementById('activity');
  const M = window.Motion;
  if (!root || !M) return;

  const $ = (id) => document.getElementById(id);
  const canvas = $('activity-canvas');
  const ctx = canvas.getContext('2d');
  const stage = $('activity-scroller');
  const tip = $('activity-tip');
  const readout = $('activity-readout');
  const live = $('activity-live');
  const viewButtons = Array.from(root.querySelectorAll('[data-view]'));

  const YAW = -0.42;           // resting rotation of the skyline, radians
  const YAW_LIMIT = 0.5;       // how far a drag can turn it either side of rest
  const PITCH = 0.62;          // elevation of the camera above the skyline
  const CELL = 0.8;            // footprint of a day, in grid units
  const MAX_HEIGHT = 11;

  const rise = M.spring(0, { response: 0.9 });
  const turn = M.spring(0, { response: 0.55, damping: 0.85 });
  const intro = M.spring(0, { response: 1.5 });

  let all = [];
  let days = [];                // the days on screen: a full year, or half on narrow screens
  let weeks = 53;
  let year = 53;
  let peak = null;             // the busiest day, if it is on screen
  let busiest = null;          // the busiest day of the whole year
  let dates = [];
  let palette = null;
  let shapes = [];             // what was painted, for hit testing
  let size = { w: 0, h: 0 };
  let hover = null;
  let selected = null;
  let drag = null;
  let frame = 0;
  let last = 0;

  const fmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const fmtShort = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const when = (d) => fmt.format(new Date(d.date + 'T00:00:00Z'));
  const describe = (d) => (d.commits === 0 ? 'No contributions' : d.commits + (d.commits === 1 ? ' contribution' : ' contributions')) + ' on ' + when(d);

  /* ---------- Colour ---------- */
  function readPalette() {
    const css = getComputedStyle(document.documentElement);
    const v = (n) => css.getPropertyValue(n).trim();
    const rgb = (hex) => {
      const n = parseInt(hex.slice(1), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };
    palette = {
      heat: [0, 1, 2, 3, 4].map((i) => rgb(v('--heat-' + i))),
      peak: rgb(v('--coral')),
      ink: v('--ink'),
      ink2: v('--ink-2'),
      font: v('--font'),
    };
  }
  const paint = (c, k, lift = 0) => 'rgb(' + c.map((x) => Math.round(x * k + (255 - x * k) * lift)).join(',') + ')';

  /* ---------- Geometry ---------- */
  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    size = { w, h };
    fitWeeks(w < 520 ? 26 : year);
    request();
  }

  /* Narrow screens show recent weeks at a readable size rather than a tiny year. */
  function fitWeeks(count) {
    if (!all.length || count === weeks && days.length) return;
    const first = year - Math.min(count, year);
    days = all.filter((d) => d.week >= first).map((d) => ({ ...d, week: d.week - first, source: d }));
    weeks = Math.min(count, year);
    peak = days.find((d) => d.source === busiest) || null;
    dates = monthStarts();
    hover = null;
    selected = null;
    $('activity-range').textContent = weeks < year ? 'Showing the last six months.' : '';
  }

  const heightOf = (d) => (d.commits === 0 ? 0.12 : 0.5 + (MAX_HEIGHT - 0.5) * Math.sqrt(d.commits / busiest.commits));

  /* Each week rises a little after the one before it. */
  const grown = (d) => {
    const t = Math.min(1, Math.max(0, intro.value * 1.7 - (d.week / weeks) * 0.7));
    return t * t * (3 - 2 * t);
  };

  function draw() {
    if (!days.length || !size.w) return;
    if (!palette) readPalette();
    const t = Math.min(1.05, Math.max(0, rise.value));
    const yaw = (YAW + turn.value) * t;
    const pitch = Math.PI / 2 + (PITCH - Math.PI / 2) * t;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const sp = Math.sin(pitch);
    const cp = Math.cos(pitch);
    const project = (x, z, y) => [x * cos - z * sin, (x * sin + z * cos) * sp - y * cp];
    const half = CELL / 2;

    const boxes = days.map((d) => {
      const x = d.week - (weeks - 1) / 2;
      const z = d.day - 3;
      const y = heightOf(d) * t * grown(d);
      const corner = (dx, dz, h) => project(x + dx * half, z + dz * half, h);
      const top = [corner(-1, -1, y), corner(1, -1, y), corner(1, 1, y), corner(-1, 1, y)];
      const front = [corner(-1, 1, y), corner(1, 1, y), corner(1, 1, 0), corner(-1, 1, 0)];
      const sx = sin < 0 ? -1 : 1;
      const side = [corner(sx, -1, y), corner(sx, 1, y), corner(sx, 1, 0), corner(sx, -1, 0)];
      return { d, depth: x * sin + z * cos, faces: [side, front, top], y };
    });
    boxes.sort((a, b) => a.depth - b.depth);

    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (const b of boxes) {
      for (const face of b.faces) {
        for (const [px, py] of face) {
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      }
    }
    const pad = 22;
    const scale = Math.min((size.w - pad * 2) / (maxX - minX), (size.h - pad * 2 - 18) / (maxY - minY));
    const ox = (size.w - (maxX - minX) * scale) / 2 - minX * scale;
    const oy = (size.h - (maxY - minY) * scale) / 2 - minY * scale + 6;

    ctx.clearRect(0, 0, size.w, size.h);
    shapes = [];
    const focus = hover || selected;
    for (const b of boxes) {
      const isPeak = b.d === peak;
      const base = isPeak && t > 0.4 ? palette.peak : palette.heat[b.d.level] || palette.heat[0];
      const lift = focus === b.d ? 0.35 : 0;
      const faces = b.faces.map((f) => f.map(([px, py]) => [ox + px * scale, oy + py * scale]));
      const shade = [0.64, 0.82, 1];
      faces.forEach((face, i) => {
        if (i < 2 && b.y < 0.02) return;
        ctx.beginPath();
        face.forEach(([px, py], j) => (j ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.closePath();
        ctx.fillStyle = paint(base, shade[i], lift);
        ctx.fill();
        // A hairline of the same colour closes the seams between faces.
        ctx.lineWidth = 0.6;
        ctx.strokeStyle = ctx.fillStyle;
        ctx.stroke();
      });
      if (focus === b.d) {
        ctx.beginPath();
        faces[2].forEach(([px, py], j) => (j ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.closePath();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = palette.ink;
        ctx.stroke();
      }
      shapes.push({ d: b.d, faces });
    }

    drawMonths(project, ox, oy, scale, t);
    placeTip();
  }

  /* Month names along the front edge, fading out as the view turns away from flat. */
  function drawMonths(project, ox, oy, scale, t) {
    const alpha = Math.max(0, 1 - t * 2.2);
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = palette.ink2;
    ctx.font = '500 11px ' + palette.font;
    ctx.textAlign = 'left';
    let lastX = -Infinity;
    for (const m of dates) {
      const [px, py] = project(m.week - (weeks - 1) / 2 - CELL / 2, -3 - CELL / 2, 0);
      const x = ox + px * scale;
      if (x - lastX < 34 || x > size.w - 24) continue;
      ctx.fillText(m.name, x, oy + py * scale - 8);
      lastX = x;
    }
    ctx.restore();
  }

  function placeTip() {
    const d = hover || selected;
    const shape = d && shapes.find((s) => s.d === d);
    if (!shape || drag) { tip.hidden = true; return; }
    const top = shape.faces[2];
    const x = top.reduce((a, p) => a + p[0], 0) / 4;
    const y = Math.min(...top.map((p) => p[1]));
    tip.textContent = (d.commits || 'No') + (d.commits === 1 ? ' contribution' : ' contributions') + ' · ' + fmtShort.format(new Date(d.date + 'T00:00:00Z'));
    tip.hidden = false;
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.min(size.w - half - 8, Math.max(half + 8, x)) + 'px';
    tip.style.top = Math.max(tip.offsetHeight + 6, y - 8) + 'px';
  }

  /* ---------- Loop: runs only while something moves ---------- */
  function request() { if (!frame) frame = requestAnimationFrame(tick); }
  function tick(now) {
    frame = 0;
    const dt = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    const moving = [rise, turn, intro].map((s) => s.step(dt)).some(Boolean);
    draw();
    if (moving) request(); else last = 0;
  }

  /* ---------- Interaction ---------- */
  const inside = (pt, poly) => {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if ((yi > pt.y) !== (yj > pt.y) && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  function pick(e) {
    const r = canvas.getBoundingClientRect();
    const pt = { x: e.clientX - r.left, y: e.clientY - r.top };
    for (let i = shapes.length - 1; i >= 0; i--) {
      if (shapes[i].faces.some((f) => inside(pt, f))) return shapes[i].d;
    }
    return null;
  }
  function select(d, announce) {
    selected = d;
    readout.textContent = d ? describe(d) : '';
    if (d && announce) live.textContent = describe(d);
    request();
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, from: turn.value, moved: false, trail: [[performance.now(), e.clientX]] };
    turn.set(turn.value);
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag) {
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 8) drag.moved = true;
      if (drag.moved && rise.target === 1) {
        let v = drag.from + dx / 380;
        const over = Math.abs(v) - YAW_LIMIT;
        if (over > 0) v = Math.sign(v) * (YAW_LIMIT + M.rubberband(over, 0.5));
        turn.set(v);
        drag.trail.push([performance.now(), e.clientX]);
        if (drag.trail.length > 6) drag.trail.shift();
        canvas.classList.add('is-dragging');
        request();
        return;
      }
    }
    if (e.pointerType !== 'touch') {
      const d = pick(e);
      if (d !== hover) { hover = d; request(); }
    }
  });
  function release(e) {
    if (!drag) return;
    const { moved, trail } = drag;
    drag = null;
    canvas.classList.remove('is-dragging');
    if (!moved) { if (e.type === 'pointerup') select(pick(e), true); return; }
    if (rise.target === 1) {
      const [t0, x0] = trail[0];
      const [t1, x1] = trail[trail.length - 1];
      const velocity = performance.now() - t1 < 80 && t1 > t0 ? ((x1 - x0) / (t1 - t0)) * 1000 : 0;
      const rest = turn.value + M.project(velocity, 0.99) / 380;
      turn.to(Math.min(YAW_LIMIT, Math.max(-YAW_LIMIT, rest)), velocity / 380);
    }
    request();
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', () => { if (hover) { hover = null; request(); } });

  canvas.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (e.key === 'Escape') { hover = null; select(null); return; }
    if (!step && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const at = selected ? days.indexOf(selected) : days.length - 1;
    let next = selected ? at + step : at;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = days.length - 1;
    hover = null;
    select(days[Math.min(days.length - 1, Math.max(0, next))], true);
  });
  canvas.addEventListener('blur', () => select(null));

  function setView(view) {
    viewButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
    root.dataset.view = view;
    const target = view === 'skyline' ? 1 : 0;
    if (M.reduced()) { rise.set(target); turn.set(0); intro.set(1); } else { rise.to(target); if (!target) turn.to(0); }
    request();
  }
  viewButtons.forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

  new MutationObserver(() => { palette = null; request(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { palette = null; request(); });
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas);
  else window.addEventListener('resize', resize);

  /* ---------- Numbers ---------- */
  function summarise(data) {
    let active = 0; let run = 0; let longest = 0;
    for (const d of all) {
      if (d.commits > 0) { active += 1; run += 1; longest = Math.max(longest, run); } else run = 0;
    }
    $('stat-total').textContent = data.total.toLocaleString('en-GB');
    $('stat-active').textContent = active.toLocaleString('en-GB');
    $('stat-streak').textContent = longest + (longest === 1 ? ' day' : ' days');
    $('stat-peak').textContent = busiest.commits.toLocaleString('en-GB');
    $('stat-peak-date').textContent = 'Busiest day, ' + data.peak.label;
    const taken = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    $('activity-snapshot').textContent = 'Snapshot taken ' + taken.format(new Date(data.fetchedAt + 'T00:00:00Z')) + '.';
    canvas.setAttribute('aria-label', data.total + ' contributions in a year; ' + active + ' active days; busiest day ' + data.peak.label +
      ' with ' + busiest.commits + '. Use the arrow keys to read each day.');
  }

  function monthStarts() {
    const name = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });
    return days.filter((d) => d.date.endsWith('-01')).map((d) => ({ week: d.week, name: name.format(new Date(d.date + 'T00:00:00Z')) }));
  }

  /* Rise once, the first time the card is properly on screen. */
  function arrive() {
    resize();
    if (M.reduced()) { setView('skyline'); return; }
    intro.set(0);
    intro.to(1);
    setView('skyline');
  }

  fetch('assets/data/github-contributions.json')
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
    .then((data) => {
      all = data.days;
      year = data.weeks;
      weeks = 0;
      busiest = all.reduce((a, d) => (d.commits > a.commits ? d : a), all[0]);
      summarise(data);
      root.classList.add('is-ready');
      resize();
      if (!('IntersectionObserver' in window)) { arrive(); return; }
      const io = new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting) { io.disconnect(); setTimeout(arrive, 250); }
      }, { threshold: 0.55 });
      io.observe(stage);
    })
    .catch(() => {
      root.classList.add('is-failed');
      readout.textContent = 'Activity data is unavailable right now. You can still see it on GitHub.';
    });
})();
