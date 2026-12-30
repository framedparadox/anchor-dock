/* Ghost Loop — every route you take to a star comes back to haunt you. */
(() => {
  'use strict';
  const A = window.Arcade;
  const M = window.Motion;
  const SIZE = 600;
  const SPEED = 245;           // px per second, the same for keys and pointer
  const STEP = 1 / 60;         // fixed time step, so a ghost replays exactly what you did
  const R = 11;
  const HIT = R * 1.65;        // slightly forgiving: ghosts must clearly overlap you
  const GRACE = 1.2;           // seconds a new ghost is harmless
  const TAIL = 16;
  const KEYS = {
    arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
    arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0],
  };

  const view = A.canvas(A.$('board'), SIZE, SIZE);
  const ctx = view.ctx;
  const fx = A.effects();
  const starSize = M.spring(1, { response: 0.4, damping: 0.55 });
  const held = new Set();

  let state = 'idle';          // idle, play, paused, dying, over
  let me = { x: SIZE / 2, y: SIZE / 2 };
  let tail = [];
  let star = { x: SIZE / 2, y: 140 };
  let ghosts = [];
  let leg = [];
  let target = null;
  let grab = null;             // touch drags are relative, so a finger never hides the dot
  let score = 0;
  let backlog = 0;
  let clock = 0;
  let overTimer = 0;
  let best = A.store.get('ghost-loop');
  let bestBefore = best;

  function placeStar() {
    let pick = null;
    for (let i = 0; i < 200; i++) {
      pick = { x: 30 + Math.random() * (SIZE - 60), y: 30 + Math.random() * (SIZE - 60) };
      const farFromMe = Math.hypot(pick.x - me.x, pick.y - me.y) > 220;
      const clear = ghosts.every((g) => {
        const p = g.path[g.i];
        return Math.hypot(pick.x - p.x, pick.y - p.y) > 50;
      });
      if (farFromMe && clear) break;
    }
    star = pick;
    if (!M.reduced()) starSize.set(0).to(1);
  }

  function hud() {
    A.stat('s-stars', score);
    A.stat('s-ghosts', ghosts.length);
    A.stat('s-best', best);
    const pause = A.$('pause');
    pause.disabled = state !== 'play' && state !== 'paused';
    pause.setAttribute('aria-pressed', String(state !== 'paused'));
    pause.setAttribute('aria-label', state === 'paused' ? 'Resume' : 'Pause');
    A.$('restart').disabled = state === 'idle';
  }

  function release() { held.clear(); target = null; grab = null; }

  function start() {
    clearTimeout(overTimer);
    state = 'play';
    me = { x: SIZE / 2, y: SIZE / 2 };
    tail = [];
    ghosts = [];
    leg = [{ ...me }];
    release();
    score = 0;
    backlog = 0;
    bestBefore = best;
    fx.clear();
    placeStar();
    hud();
    A.say('Collect the star.');
  }

  function end(ghost) {
    state = 'dying';
    release();
    fx.shake(18);
    fx.burst(me.x, me.y, [A.colors().azure, A.colors().rose, '#ffffff'], { count: 44, speed: 330, life: 0.9 });
    ghost.struck = true;
    A.sound('lose');
    A.haptic([60, 40, 90]);
    hud();
    overTimer = setTimeout(() => {
      state = 'over';
      hud();
      A.overlay({
        title: 'Caught by your past',
        text: score ? 'One of your own routes found you.' : 'Grab the first star to begin the loop.',
        button: 'Loop again',
        stats: [['Stars', score], ['Best', best]],
        badge: score > bestBefore ? 'New best' : '',
      }, start);
    }, 800);
  }

  function setPaused(paused) {
    if (paused && state === 'play') {
      state = 'paused';
      release();
      hud();
      A.overlay({ title: 'Paused', text: 'Your past is waiting.', button: 'Resume' }, () => { state = 'play'; hud(); });
    } else if (!paused && state === 'paused') {
      A.hideOverlay();
      state = 'play';
      hud();
    }
  }

  function step() {
    let dx = 0;
    let dy = 0;
    held.forEach((k) => { dx += KEYS[k][0]; dy += KEYS[k][1]; });
    const reach = SPEED * STEP;
    if (dx || dy) {
      const len = Math.hypot(dx, dy);
      dx = (dx / len) * reach;
      dy = (dy / len) * reach;
    } else if (target) {
      const tx = target.x - me.x;
      const ty = target.y - me.y;
      const len = Math.hypot(tx, ty);
      if (len > 0.5) {
        const m = Math.min(reach, len);
        dx = (tx / len) * m;
        dy = (ty / len) * m;
      }
    }
    const nx = Math.min(SIZE - R, Math.max(R, me.x + dx));
    const ny = Math.min(SIZE - R, Math.max(R, me.y + dy));
    // Only movement is recorded, so waiting never creates a parked ghost.
    if (Math.hypot(nx - me.x, ny - me.y) > 0.1) {
      me = { x: nx, y: ny };
      leg.push({ x: nx, y: ny });
    }
    tail.push({ ...me });
    if (tail.length > TAIL) tail.shift();

    for (const g of ghosts) {
      g.age += STEP;
      if (g.path.length > 1) {
        if (g.i + g.dir < 0 || g.i + g.dir >= g.path.length) g.dir *= -1; // walk there and back
        g.i += g.dir;
      }
      const p = g.path[g.i];
      if (g.age > GRACE && Math.hypot(p.x - me.x, p.y - me.y) < HIT) { end(g); return; }
    }

    if (Math.hypot(star.x - me.x, star.y - me.y) < R + 13) {
      score += 1;
      if (score > best) { best = score; A.store.set('ghost-loop', best); }
      fx.burst(star.x, star.y, ['#ffd665', A.colors().coral], { count: 26, speed: 250 });
      fx.label(star.x, star.y - 14, '+1', A.colors().ink);
      ghosts.push({ path: leg, i: 0, dir: 1, age: 0 });
      leg = [{ ...me }];
      A.sound('good');
      A.haptic(14);
      placeStar();
      hud();
      A.say('Star ' + score + '. A new ghost is retracing that route.');
    }
  }

  function update(dt) {
    if (state === 'paused') return;
    clock += dt;
    fx.step(dt);
    starSize.step(dt);
    if (state !== 'play') return;
    backlog += dt;
    while (backlog >= STEP && state === 'play') { backlog -= STEP; step(); }
  }

  function drawStar(x, y, r, spin) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = spin - Math.PI / 2 + (i * Math.PI) / 5;
      const d = i % 2 ? r * 0.48 : r;
      ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.fillStyle = '#ffc53d';
    ctx.strokeStyle = '#ffc53d';
    ctx.fill();
    ctx.stroke();
  }

  /* A tapering ribbon behind a moving dot. */
  function ribbon(points, color, strength) {
    ctx.lineCap = 'round';
    for (let i = 1; i < points.length; i++) {
      const k = i / points.length;
      ctx.beginPath();
      ctx.moveTo(points[i - 1].x, points[i - 1].y);
      ctx.lineTo(points[i].x, points[i].y);
      ctx.lineWidth = R * 1.7 * k;
      ctx.strokeStyle = A.alpha(color, strength * k);
      ctx.stroke();
    }
  }

  function draw() {
    const c = A.colors();
    ctx.fillStyle = c.paper;
    ctx.fillRect(0, 0, SIZE, SIZE);

    ctx.save();
    fx.offset(ctx);
    ctx.fillStyle = c.line;
    ctx.globalAlpha = 0.7;
    for (let x = 30; x < SIZE; x += 30) {
      for (let y = 30; y < SIZE; y += 30) ctx.fillRect(x - 1, y - 1, 2, 2);
    }
    ctx.globalAlpha = 1;

    // The route you are laying down right now: it becomes the next ghost.
    if (leg.length > 1) {
      ctx.strokeStyle = A.alpha(c.azure, 0.3);
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash([2, 8]);
      ctx.beginPath();
      leg.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ghosts.forEach((g) => {
      const p = g.path[g.i];
      const arming = g.age <= GRACE;
      const past = [];
      for (let k = TAIL - 1; k >= 0; k--) {
        const q = g.path[g.i - g.dir * k];
        if (q) past.push(q);
      }
      if (!arming) ribbon(past, c.rose, 0.22);
      ctx.globalAlpha = arming ? 0.4 : 0.92;
      if (g.struck) A.glow(ctx, p.x, p.y, R * 4, c.rose, 0.6);
      A.orb(ctx, p.x, p.y, R, c.rose);
      [-3.6, 3.6].forEach((ex) => A.circle(ctx, p.x + ex, p.y - 2, 2.1, '#ffffff'));
      if (arming) {
        ctx.setLineDash([4, 5]);
        ctx.lineDashOffset = -clock * 18;
        ctx.strokeStyle = c.rose;
        ctx.lineWidth = 1.5;
        A.circle(ctx, p.x, p.y, R + 7);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
      }
      ctx.globalAlpha = 1;
    });

    const s = Math.max(0, starSize.value);
    const bob = M.reduced() ? 0 : Math.sin(clock * 4);
    A.glow(ctx, star.x, star.y, 40 * s, '#ffc53d', 0.45 + 0.1 * bob);
    drawStar(star.x, star.y, (13 + bob) * s, M.reduced() ? 0 : Math.sin(clock * 1.4) * 0.25);

    if (state !== 'dying' && state !== 'over') {
      ribbon(tail, c.azure, 0.35);
      A.glow(ctx, me.x, me.y, R * 3, c.azure, 0.35);
      A.orb(ctx, me.x, me.y, R, c.azure);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffffff';
      A.circle(ctx, me.x, me.y, R);
      ctx.stroke();
    }
    fx.draw(ctx);
    ctx.restore();
  }

  document.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (A.keyIsForPage(e)) return;
    if (k === 'p' || k === 'escape') { setPaused(state === 'play'); return; }
    if (!KEYS[k] || state !== 'play') return;
    e.preventDefault();
    target = null;
    held.add(k);
  });
  document.addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });

  view.el.addEventListener('pointerdown', (e) => {
    if (state !== 'play' || e.button !== 0) return;
    view.el.setPointerCapture(e.pointerId);
    const p = view.point(e);
    if (e.pointerType === 'touch') { grab = { from: p, me: { ...me } }; target = { ...me }; } else { grab = null; target = p; }
  });
  view.el.addEventListener('pointermove', (e) => {
    if (!target) return;
    const p = view.point(e);
    target = grab ? { x: grab.me.x + (p.x - grab.from.x) * 1.25, y: grab.me.y + (p.y - grab.from.y) * 1.25 } : p;
  });
  ['pointerup', 'pointercancel'].forEach((type) => view.el.addEventListener(type, () => { target = null; grab = null; }));

  A.$('pause').addEventListener('click', () => setPaused(state === 'play'));
  A.$('restart').addEventListener('click', () => { A.hideOverlay(); start(); });

  hud();
  A.overlay({
    title: 'Ghost Loop',
    text: 'Collect stars. Each route you take returns as a ghost that walks it forever. Do not touch your past.',
    button: 'Start',
  }, start);
  A.loop((dt) => { update(dt); draw(); });
})();
