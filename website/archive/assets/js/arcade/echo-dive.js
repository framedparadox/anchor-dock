/* Echo Dive — find the beacon in a flooded maze you can only see by sonar. */
(() => {
  'use strict';
  const A = window.Arcade;
  const M = window.Motion;
  const SIZE = 600;
  const PING_COST = 4;
  const PING_SPEED = 430;      // px per second
  const PING_RANGE_CELLS = 4.2;
  const GLOW_SECONDS = 2.8;
  // Wall bits per cell, and the step each direction takes.
  const DIRS = {
    up: { bit: 1, back: 4, dx: 0, dy: -1 },
    right: { bit: 2, back: 8, dx: 1, dy: 0 },
    down: { bit: 4, back: 1, dx: 0, dy: 1 },
    left: { bit: 8, back: 2, dx: -1, dy: 0 },
  };

  const view = A.canvas(A.$('board'), SIZE, SIZE);
  const ctx = view.ctx;
  const fx = A.effects();
  const px = M.spring(0, { response: 0.24, damping: 0.82, precision: 0.05 });
  const py = M.spring(0, { response: 0.24, damping: 0.82, precision: 0.05 });
  const bubbles = Array.from({ length: 26 }, () => ({ x: Math.random() * SIZE, y: Math.random() * SIZE, r: 0.6 + Math.random() * 1.8, v: 6 + Math.random() * 16 }));

  /* Depth-first "recursive backtracker": every cell is reachable, with exactly one route. */
  function carve(n) {
    const cells = new Array(n * n).fill(15);
    const seen = new Array(n * n).fill(false);
    const stack = [0];
    seen[0] = true;
    while (stack.length) {
      const i = stack[stack.length - 1];
      const x = i % n;
      const y = Math.floor(i / n);
      const open = Object.values(DIRS).filter((d) => {
        const nx = x + d.dx;
        const ny = y + d.dy;
        return nx >= 0 && ny >= 0 && nx < n && ny < n && !seen[ny * n + nx];
      });
      if (!open.length) { stack.pop(); continue; }
      const d = open[A.rand(open.length)];
      const j = (y + d.dy) * n + x + d.dx;
      cells[i] &= ~d.bit;
      cells[j] &= ~d.back;
      seen[j] = true;
      stack.push(j);
    }
    return cells;
  }

  /* Breadth-first search from the start: the farthest cell becomes the beacon. */
  function farthest(cells, n) {
    const dist = new Array(n * n).fill(-1);
    dist[0] = 0;
    const queue = [0];
    let best = 0;
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q];
      if (dist[i] > dist[best]) best = i;
      for (const d of Object.values(DIRS)) {
        if (cells[i] & d.bit) continue;
        const j = i + d.dx + d.dy * n;
        if (dist[j] < 0) { dist[j] = dist[i] + 1; queue.push(j); }
      }
    }
    return { cell: best, steps: dist[best] };
  }

  function wallSegments(cells, n, size) {
    const walls = new Map();
    const add = (x1, y1, x2, y2) => {
      const key = [x1, y1, x2, y2].join(',');
      if (!walls.has(key)) {
        walls.set(key, {
          x1: x1 * size, y1: y1 * size, x2: x2 * size, y2: y2 * size,
          mx: ((x1 + x2) / 2) * size, my: ((y1 + y2) / 2) * size, glow: 0,
        });
      }
    };
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const c = cells[y * n + x];
        if (c & 1) add(x, y, x + 1, y);
        if (c & 2) add(x + 1, y, x + 1, y + 1);
        if (c & 4) add(x, y + 1, x + 1, y + 1);
        if (c & 8) add(x, y, x, y + 1);
      }
    }
    return walls;
  }

  let state = 'idle';
  let depth = 1;
  let n, cell, cells, walls, exit, air, fullAir, pos, pings, trail, clearTimer, overTimer;
  let clock = 0;
  let best = A.store.get('echo-dive');
  let bestBefore = best;

  const centre = (i) => ({ x: (i % n + 0.5) * cell, y: (Math.floor(i / n) + 0.5) * cell });

  function setup() {
    n = Math.min(7 + (depth - 1) * 2, 17);
    cell = SIZE / n;
    cells = carve(n);
    walls = wallSegments(cells, n, cell);
    const goal = farthest(cells, n);
    exit = goal.cell;
    air = fullAir = Math.round(goal.steps * 1.6) + 30;
    pos = 0;
    const c = centre(0);
    px.set(c.x);
    py.set(c.y);
    pings = [{ ...c, r: 0 }]; // the first ping of each dive is free
    trail = new Set([0]);
    fx.clear();
    hud();
  }

  function hud() {
    A.stat('s-depth', depth);
    A.stat('s-air', Math.max(0, air));
    A.stat('s-best', best);
    const gauge = A.$('gauge');
    const left = Math.max(0, air / fullAir);
    gauge.firstElementChild.style.transform = 'scaleX(' + left.toFixed(3) + ')';
    gauge.classList.toggle('is-low', left < 0.25);
    A.$('ping').disabled = state !== 'play' || air < PING_COST;
    A.$('restart').disabled = state === 'idle';
  }

  function start() {
    state = 'play';
    setup();
    A.sound('ping');
    A.say('Depth ' + depth + '. Ping to look around.');
  }

  function begin() {
    clearTimeout(overTimer);
    depth = 1;
    bestBefore = best;
    start();
  }

  function drown() {
    state = 'over';
    walls.forEach((w) => { w.glow = 1; });
    A.sound('lose');
    A.haptic([40, 60, 80]);
    fx.shake(14);
    hud();
    const reached = depth;
    overTimer = setTimeout(() => {
      A.overlay({
        title: 'Out of air',
        text: 'The maze is lit. See how close you were.',
        button: 'Dive again',
        stats: [['Depth reached', reached], ['Deepest beacon', best]],
        badge: best > bestBefore ? 'New best' : '',
      }, begin);
    }, 900);
  }

  function ping() {
    if (state !== 'play' || air < PING_COST) return;
    air -= PING_COST;
    pings.push({ x: px.value, y: py.value, r: 0 });
    A.sound('ping');
    A.haptic(12);
    hud();
    if (air <= 0) drown();
  }

  function move(name) {
    if (state !== 'play') return;
    const d = DIRS[name];
    air -= 1;
    if (cells[pos] & d.bit) {
      // Bumping nudges toward the wall, springs back and lights what you hit.
      const x = pos % n;
      const y = Math.floor(pos / n);
      const edge = {
        up: [x, y, x + 1, y], right: [x + 1, y, x + 1, y + 1],
        down: [x, y + 1, x + 1, y + 1], left: [x, y, x, y + 1],
      }[name];
      const wall = walls.get(edge.join(','));
      if (wall) {
        wall.glow = 1;
        fx.burst(wall.mx, wall.my, '#a9f7ff', { count: 9, speed: 110, size: 3, life: 0.5 });
      }
      if (!M.reduced()) { px.velocity += d.dx * cell * 9; py.velocity += d.dy * cell * 9; }
      A.sound('bump');
      A.haptic(25);
      A.say('Wall.');
    } else {
      pos += d.dx + d.dy * n;
      trail.add(pos);
      const c = centre(pos);
      px.to(c.x);
      py.to(c.y);
      A.sound('move');
    }
    if (pos === exit) {
      best = Math.max(best, depth);
      A.store.set('echo-dive', best);
      state = 'clear';
      clearTimer = 1.3;
      walls.forEach((w) => { w.glow = 1; });
      const c = centre(exit);
      fx.burst(c.x, c.y, ['#ff6a3d', '#ffd665', '#ffffff'], { count: 46, speed: 300, life: 1 });
      fx.label(Math.min(SIZE - 90, Math.max(90, c.x)), Math.max(60, c.y - 30), 'Beacon found', '#ffffff');
      A.sound('win');
      A.haptic([15, 40, 30]);
      A.say('Beacon found at depth ' + depth + '.');
      hud();
      return;
    }
    hud();
    if (air <= 0) drown();
  }

  function update(dt) {
    clock += dt;
    px.step(dt);
    py.step(dt);
    fx.step(dt);
    if (!M.reduced()) bubbles.forEach((b) => { b.y -= b.v * dt; if (b.y < -4) { b.y = SIZE + 4; b.x = Math.random() * SIZE; } });

    if (state === 'play') walls.forEach((w) => { w.glow = Math.max(0, w.glow - dt / GLOW_SECONDS); });
    const range = cell * PING_RANGE_CELLS;
    pings.forEach((p) => {
      const before = p.r;
      p.r += PING_SPEED * dt;
      walls.forEach((w) => {
        const d = Math.hypot(w.mx - p.x, w.my - p.y);
        if (d >= before && d < p.r && d <= range) w.glow = 1;
      });
    });
    pings = pings.filter((p) => p.r < range);

    if (state === 'clear') {
      clearTimer -= dt;
      if (clearTimer <= 0) { depth += 1; start(); }
    }
  }

  function draw() {
    const c = A.colors();
    // The sonar screen stays dark in both themes.
    const sea = ctx.createRadialGradient(SIZE / 2, SIZE * 0.35, 40, SIZE / 2, SIZE / 2, SIZE * 0.8);
    sea.addColorStop(0, '#0a2735');
    sea.addColorStop(1, '#02090e');
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, SIZE, SIZE);

    ctx.save();
    fx.offset(ctx);
    bubbles.forEach((b) => A.circle(ctx, b.x, b.y, b.r, 'rgba(160,240,255,0.14)'));
    trail.forEach((i) => { const p = centre(i); A.circle(ctx, p.x, p.y, 3, 'rgba(47,215,180,0.28)'); });

    const range = cell * PING_RANGE_CELLS;
    pings.forEach((p) => {
      const k = 1 - p.r / range;
      A.circle(ctx, p.x, p.y, p.r);
      ctx.strokeStyle = 'rgba(94,230,210,' + (0.14 * k).toFixed(3) + ')';
      ctx.lineWidth = 18;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(160,250,235,' + (0.75 * k).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.stroke();
    });

    ctx.lineCap = 'round';
    walls.forEach((w) => {
      if (w.glow <= 0) return;
      ctx.beginPath();
      ctx.moveTo(w.x1, w.y1);
      ctx.lineTo(w.x2, w.y2);
      ctx.strokeStyle = 'rgba(90,220,255,' + (w.glow * 0.2).toFixed(3) + ')';
      ctx.lineWidth = 11;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(175,245,255,' + w.glow.toFixed(3) + ')';
      ctx.lineWidth = 3;
      ctx.stroke();
    });

    const e = centre(exit);
    const calm = M.reduced();
    const pulse = calm ? 0.5 : 0.5 + 0.5 * Math.sin(clock * 3);
    A.glow(ctx, e.x, e.y, cell * (0.55 + 0.2 * pulse), c.coral, 0.65);
    if (!calm) {
      const k = (clock * 0.55) % 1;
      A.circle(ctx, e.x, e.y, cell * (0.15 + k * 0.5));
      ctx.strokeStyle = A.alpha(c.coral, 1 - k);
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    A.orb(ctx, e.x, e.y, cell * 0.14, c.coral);

    // You: stretched a little along the direction of travel.
    const speed = Math.hypot(px.velocity, py.velocity);
    const stretch = Math.min(0.28, speed / 2600);
    ctx.save();
    ctx.translate(px.value, py.value);
    A.glow(ctx, 0, 0, cell * 0.75, '#8df5ff', 0.4);
    ctx.rotate(Math.atan2(py.velocity, px.velocity));
    ctx.scale(1 + stretch, 1 - stretch * 0.6);
    A.orb(ctx, 0, 0, cell * 0.21, '#dffbff');
    ctx.restore();

    fx.draw(ctx);
    ctx.restore();
  }

  A.controls(view.el, {
    direction: move,
    tap: ping,
    key: (e) => { if (e.key === ' ') { e.preventDefault(); if (!e.repeat) ping(); } },
  });
  A.$('ping').addEventListener('click', ping);
  A.$('restart').addEventListener('click', () => { A.hideOverlay(); begin(); });

  setup();
  A.overlay({
    title: 'Echo Dive',
    text: 'The water is black. Ping to light the walls, then reach the orange beacon before your air runs out.',
    button: 'Dive',
  }, begin);
  A.loop((dt) => { update(dt); draw(); });
})();
