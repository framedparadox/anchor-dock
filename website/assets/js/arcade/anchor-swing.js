/* Anchor Swing — release a swinging anchor so it splashes down inside the berth. */
(() => {
  'use strict';
  const A = window.Arcade;
  const M = window.Motion;
  const W = 600;
  const H = 460;
  const PIVOT = { x: W / 2, y: 36 };
  const CHAIN = 150;
  const SWING = 1.15;          // radians either side of straight down
  const GRAVITY = 900;
  const WATER = 404;
  const STEP = 1 / 120;        // preview, placement and flight all use the same step

  const view = A.canvas(A.$('board'), W, H);
  const ctx = view.ctx;
  const fx = A.effects();
  const dip = M.spring(0, { response: 0.4, damping: 0.35, precision: 0.02 });
  const slide = M.spring(430, { response: 0.6, damping: 0.8, precision: 0.05 });
  const stars = Array.from({ length: 60 }, () => ({ x: Math.random() * W, y: Math.random() * 250, r: 0.5 + Math.random() * 1.2, p: Math.random() * 6 }));
  const clouds = [{ x: 90, y: 86, s: 1 }, { x: 380, y: 148, s: 0.7 }, { x: 520, y: 64, s: 0.85 }];

  let state = 'idle';
  let phase = 0;
  let clock = 0;
  let backlog = 0;
  let score = 0;
  let hits = 0;
  let lives = 3;
  let streak = 0;
  let wind = 0;
  let flight = null;
  let wake = [];
  let splash = null;
  let pause = 0;
  let berth = { home: 430, x: 430, w: 120, drift: 0, t: 0 };
  let best = A.store.get('anchor-swing');
  let bestBefore = best;

  const speed = () => 2.1 + Math.min(hits * 0.05, 1.1);

  /* Where the anchor is, and how fast it is moving, at a point in the swing. */
  function swingAt(p) {
    const angle = SWING * Math.sin(p);
    const rate = SWING * speed() * Math.cos(p);
    return {
      x: PIVOT.x + CHAIN * Math.sin(angle),
      y: PIVOT.y + CHAIN * Math.cos(angle),
      vx: CHAIN * Math.cos(angle) * rate,
      vy: -CHAIN * Math.sin(angle) * rate,
      angle,
    };
  }

  function advance(b) {
    b.vx += wind * STEP;
    b.vy += GRAVITY * STEP;
    b.x += b.vx * STEP;
    b.y += b.vy * STEP;
  }

  function trajectory(p) {
    const b = swingAt(p);
    const points = [];
    while (b.y < WATER) { advance(b); points.push({ x: b.x, y: b.y }); }
    return points;
  }

  /* The berth is only ever placed where some release can actually land. */
  function placeBerth() {
    const width = Math.max(54, 120 - hits * 5);
    const margin = width / 2 + 12;
    const drift = hits >= 8 ? Math.min(16 + (hits - 8) * 3, 44) : 0;
    const spots = [];
    for (let i = 0; i < 240; i++) {
      const path = trajectory((i / 240) * Math.PI * 2);
      const x = path[path.length - 1].x;
      if (x >= margin && x <= W - margin) spots.push(x);
    }
    const fresh = spots.filter((x) => Math.abs(x - berth.home) > 70);
    const pool = fresh.length ? fresh : spots;
    const home = pool.length ? pool[A.rand(pool.length)] : W / 2;
    berth = { home, x: slide.value, w: width, drift, t: 0 };
    if (M.reduced()) slide.set(home); else slide.to(home);
  }

  function hud() {
    A.stat('s-score', score);
    A.stat('s-lives', lives);
    A.stat('s-wind', wind === 0 ? 'Calm' : (wind > 0 ? '→ ' : '← ') + Math.round(Math.abs(wind) / 10));
    A.stat('s-best', best);
    A.$('drop').disabled = state !== 'play';
    A.$('restart').disabled = state === 'idle';
  }

  function start() {
    state = 'play';
    score = 0; hits = 0; lives = 3; streak = 0; wind = 0;
    flight = null; splash = null; pause = 0; phase = 0; wake = [];
    bestBefore = best;
    fx.clear();
    placeBerth();
    hud();
    A.say('Drop the anchor into the berth.');
  }

  function release() {
    if (state !== 'play' || flight || pause > 0) return;
    flight = swingAt(phase);
    wake = [];
    backlog = 0;
    A.sound('drop');
    A.haptic(10);
  }

  function land(x) {
    const off = Math.abs(x - berth.x);
    const hit = off <= berth.w / 2;
    const c = A.colors();
    splash = { x, age: 0, hit };
    flight = null;
    pause = 1;
    let label;
    A.sound('splash');
    fx.burst(x, WATER, ['#ffffff', '#9fd2ff', c.azure], { count: 30, speed: 220, gravity: 700, up: 170, size: 4 });
    if (hit) {
      const perfect = off <= berth.w * 0.14;
      streak = perfect ? streak + 1 : 0;
      const points = perfect ? 3 + Math.min(streak - 1, 4) : 1;
      score += points;
      hits += 1;
      if (score > best) { best = score; A.store.set('anchor-swing', best); }
      label = perfect ? 'Dead centre +' + points : 'Docked +1';
      if (!M.reduced()) dip.velocity += perfect ? 190 : 110;
      if (perfect) {
        fx.shake(9);
        fx.burst(x, WATER - 8, ['#ffd665', c.coral, c.teal], { count: 34, speed: 300, gravity: 420, up: 200 });
      }
      A.sound(perfect ? 'win' : 'good');
      A.haptic(perfect ? [15, 30, 30] : 20);
    } else {
      streak = 0;
      lives -= 1;
      label = x < berth.x ? 'Short to the left' : 'Wide to the right';
      A.sound('bump');
      A.haptic([50, 40, 50]);
    }
    fx.label(Math.min(W - 100, Math.max(100, x)), WATER - 58, label, c.ink);
    A.say(label + '. Score ' + score + ', anchors left ' + lives + '.');
    hud();
  }

  function nextThrow() {
    if (lives <= 0) {
      state = 'over';
      hud();
      A.sound('lose');
      A.overlay({
        title: 'Anchors gone',
        text: 'Three went wide. The harbour is still there.',
        button: 'Cast off again',
        stats: [['Score', score], ['Best', best]],
        badge: score > bestBefore ? 'New best' : '',
      }, start);
      return;
    }
    if (splash && splash.hit) {
      const strength = Math.min(hits * 9, 120);
      wind = hits >= 4 ? Math.round((Math.random() * 2 - 1) * strength) : 0;
      placeBerth();
      hud();
    }
  }

  function update(dt) {
    clock += dt;
    fx.step(dt);
    dip.step(dt);
    slide.step(dt);
    if (state === 'play' || state === 'idle') phase += speed() * dt;
    if (berth.drift) berth.t += dt;
    const sway = berth.drift ? Math.sin(berth.t * 1.3) * berth.drift : 0;
    berth.x = Math.min(W - berth.w / 2, Math.max(berth.w / 2, slide.value + sway));
    clouds.forEach((cloud) => {
      if (M.reduced()) return;
      cloud.x += (6 * cloud.s + wind * 0.45) * dt;
      if (cloud.x > W + 80) cloud.x = -80;
      if (cloud.x < -80) cloud.x = W + 80;
    });
    if (flight) {
      backlog += dt;
      while (flight && backlog >= STEP) {
        backlog -= STEP;
        advance(flight);
        wake.push({ x: flight.x, y: flight.y });
        if (wake.length > 34) wake.shift();
        if (flight.y >= WATER) land(flight.x);
      }
    } else if (wake.length) wake.splice(0, 2);
    if (splash) splash.age += dt;
    if (pause > 0) { pause -= dt; if (pause <= 0 && state === 'play') nextThrow(); }
  }

  /* ---------- Scene ---------- */
  function sky(c) {
    const g = ctx.createLinearGradient(0, 0, 0, WATER);
    if (c.dark) { g.addColorStop(0, '#05081a'); g.addColorStop(1, '#2a2160'); } else { g.addColorStop(0, '#bfe2ff'); g.addColorStop(1, '#fff1e4'); }
    ctx.fillStyle = g;
    ctx.fillRect(-12, -12, W + 24, H + 24);
    if (c.dark) {
      stars.forEach((s) => A.circle(ctx, s.x, s.y, s.r, 'rgba(255,255,255,' + (0.35 + 0.3 * Math.sin(clock * 1.2 + s.p)).toFixed(3) + ')'));
      A.glow(ctx, 96, 108, 80, '#cfd8ff', 0.28);
      A.circle(ctx, 96, 108, 24, '#e9ecff');
    } else {
      A.glow(ctx, 96, 108, 100, '#ffd27a', 0.7);
      A.circle(ctx, 96, 108, 27, '#ffdd8f');
    }
    clouds.forEach((cl) => {
      ctx.save();
      ctx.translate(cl.x, cl.y);
      ctx.scale(cl.s, cl.s);
      ctx.beginPath();
      [[-30, 4, 18], [-6, -6, 25], [22, 2, 20], [40, 8, 13]].forEach(([x, y, r]) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); });
      ctx.fillStyle = c.dark ? 'rgba(150,150,220,0.16)' : 'rgba(255,255,255,0.82)';
      ctx.fill();
      ctx.restore();
    });
    if (wind && !M.reduced()) {
      ctx.strokeStyle = c.dark ? 'rgba(255,255,255,0.3)' : 'rgba(40,90,150,0.3)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (let i = 0; i < 9; i++) {
        const x = ((i * 137 + clock * wind * 3) % (W + 100) + W + 100) % (W + 100) - 50;
        const y = 70 + ((i * 71) % 260);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - wind * 0.3, y);
        ctx.stroke();
      }
    }
  }

  function wave(c, level, offset, amp, top, bottom) {
    const g = ctx.createLinearGradient(0, level - amp, 0, H);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-12, H + 12);
    for (let x = -12; x <= W + 12; x += 12) ctx.lineTo(x, level + Math.sin(x / 38 + (M.reduced() ? 0 : clock * 1.6) + offset) * amp);
    ctx.lineTo(W + 12, H + 12);
    ctx.fill();
  }

  /* Two posts and a bright deck showing exactly what counts. */
  function drawBerth(c) {
    const y = WATER + dip.value;
    const left = berth.x - berth.w / 2;
    [left - 8, left + berth.w].forEach((x) => {
      A.roundRect(ctx, x, y - 30, 8, 44, 4);
      ctx.fillStyle = c.dark ? '#8a8aa8' : '#5b6178';
      ctx.fill();
      A.circle(ctx, x + 4, y - 33, 5, c.coral);
    });
    A.roundRect(ctx, left, y - 5, berth.w, 12, 6);
    ctx.fillStyle = c.teal;
    ctx.fill();
    A.roundRect(ctx, berth.x - berth.w * 0.14, y - 5, berth.w * 0.28, 12, 6);
    ctx.fillStyle = '#ffd665';
    ctx.fill();
    A.roundRect(ctx, left + 4, y - 3.5, berth.w - 8, 2.5, 1.2);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fill();
  }

  function drawAnchor(c, x, y, tilt) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const trace = () => {
      ctx.beginPath();
      ctx.arc(0, -9, 4.5, 0, Math.PI * 2);
      ctx.moveTo(0, -4); ctx.lineTo(0, 19);
      ctx.moveTo(-10, 2); ctx.lineTo(10, 2);
      ctx.moveTo(-16, 7);
      ctx.quadraticCurveTo(-13, 21, 0, 20);
      ctx.quadraticCurveTo(13, 21, 16, 7);
    };
    trace();
    ctx.strokeStyle = c.dark ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 8;
    ctx.stroke();
    const metal = ctx.createLinearGradient(-16, -12, 16, 20);
    metal.addColorStop(0, c.dark ? '#ffffff' : '#56607a');
    metal.addColorStop(1, c.dark ? '#9aa0bb' : '#151a2b');
    ctx.strokeStyle = metal;
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.restore();
  }

  function chain(c, to) {
    const dx = to.x - PIVOT.x;
    const dy = to.y - 10 - PIVOT.y;
    const length = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    ctx.strokeStyle = c.dark ? '#b9bdd4' : '#4a5470';
    ctx.lineWidth = 2;
    for (let i = 0, d = 6; d < length; i++, d += 10) {
      ctx.save();
      ctx.translate(PIVOT.x + (dx * d) / length, PIVOT.y + (dy * d) / length);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.5, i % 2 ? 1.4 : 3.4, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function draw() {
    const c = A.colors();
    ctx.save();
    fx.offset(ctx);
    sky(c);

    // Crane beam
    A.roundRect(ctx, PIVOT.x - 58, 12, 116, 18, 9);
    ctx.fillStyle = c.dark ? '#4a4a66' : '#5b6178';
    ctx.fill();
    A.circle(ctx, PIVOT.x, PIVOT.y - 4, 7, c.coral);

    wave(c, WATER - 8, 1.1, 5, c.dark ? '#1d2f6e' : '#9cd0ff', c.dark ? '#0a1236' : '#5aa9f2');
    drawBerth(c);

    const hanging = swingAt(phase);

    // Training line for the first two catches.
    if (state === 'play' && !flight && pause <= 0 && hits < 2) {
      trajectory(phase).forEach((p, i) => {
        if (i % 7 === 0) A.circle(ctx, p.x, p.y, 2.6, c.dark ? 'rgba(255,255,255,0.7)' : 'rgba(20,50,90,0.55)');
      });
    }

    for (let i = 1; i < wake.length; i++) {
      A.circle(ctx, wake[i].x, wake[i].y, 1 + (i / wake.length) * 5, 'rgba(255,255,255,' + ((i / wake.length) * 0.4).toFixed(3) + ')');
    }
    if (!flight && pause <= 0 && state !== 'over') {
      chain(c, hanging);
      drawAnchor(c, hanging.x, hanging.y, -hanging.angle);
    }
    if (flight) drawAnchor(c, flight.x, flight.y, Math.atan2(flight.vx, Math.max(60, flight.vy)) * -0.5);

    wave(c, WATER + 10, 2.4, 6, c.dark ? 'rgba(38,84,180,0.82)' : 'rgba(45,140,245,0.72)', c.dark ? '#050a22' : '#1763b8');

    if (splash && splash.age < 0.9) {
      const k = splash.age / 0.9;
      [0, 0.22].forEach((late) => {
        const t = k - late;
        if (t < 0) return;
        ctx.beginPath();
        ctx.ellipse(splash.x, WATER + 3, 12 + t * 60, 4 + t * 16, 0, 0, Math.PI * 2);
        ctx.strokeStyle = A.alpha(splash.hit ? '#ffffff' : c.rose, 1 - t);
        ctx.lineWidth = 3;
        ctx.stroke();
      });
    }
    fx.draw(ctx);
    ctx.restore();
  }

  view.el.addEventListener('pointerdown', (e) => { if (e.button === 0) release(); });
  document.addEventListener('keydown', (e) => {
    if (A.keyIsForPage(e) || (e.key !== ' ' && e.key !== 'Enter')) return;
    e.preventDefault();
    if (!e.repeat) release();
  });
  // The button acts on press, like the board; the click handler covers keyboards.
  A.$('drop').addEventListener('pointerdown', (e) => { if (e.button === 0) release(); });
  A.$('drop').addEventListener('click', release);
  A.$('restart').addEventListener('click', () => { A.hideOverlay(); start(); });

  hud();
  A.overlay({
    title: 'Anchor Swing',
    text: 'Let go at the right moment. Hit the gold centre for bonus points. Three misses and you are adrift.',
    button: 'Cast off',
  }, start);
  A.loop((dt) => { update(dt); draw(); });
})();
