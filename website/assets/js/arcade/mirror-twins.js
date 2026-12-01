/* Mirror Twins — one set of controls, two sailors, and the right one moves in reverse. */
(() => {
  'use strict';
  const A = window.Arcade;
  const M = window.Motion;
  const N = 6;
  const CELL = 48;
  const BOARD = N * CELL;
  const W = 640;
  const H = 320;
  const ORIGINS = [{ x: 8, y: 16 }, { x: W - BOARD - 8, y: 16 }];
  const STEPS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const MIRROR = { up: 'up', down: 'down', left: 'right', right: 'left' };
  const NAMES = Object.keys(STEPS);

  const view = A.canvas(A.$('board'), W, H);
  const ctx = view.ctx;
  const fx = A.effects();
  const make = () => M.spring(0, { response: 0.28, damping: 0.72, precision: 0.05 });
  const bodies = [0, 1].map(() => ({ x: make(), y: make(), hop: M.spring(0, { response: 0.36, damping: 0.42, precision: 0.05 }), look: [0, 0] }));

  /* One twin takes one step, staying put against a rock or the edge. */
  function walk(walls, at, dir) {
    const x = (at % N) + STEPS[dir][0];
    const y = Math.floor(at / N) + STEPS[dir][1];
    if (x < 0 || y < 0 || x >= N || y >= N) return at;
    const next = y * N + x;
    return walls.has(next) ? at : next;
  }

  const moveBoth = (level, pair, dir) => [
    walk(level.walls[0], pair[0], dir),
    walk(level.walls[1], pair[1], MIRROR[dir]),
  ];

  /* Breadth-first search over every position the pair can be in.
     Returns the fewest moves and the first of them, or null. */
  function solve(level, from) {
    const code = (p) => p[0] * N * N + p[1];
    const goal = code(level.goal);
    const seen = new Set([code(from)]);
    let frontier = [[from, null]];
    for (let depth = 0; frontier.length; depth++) {
      const next = [];
      for (const [pair, first] of frontier) {
        if (code(pair) === goal) return { depth, first };
        for (const dir of NAMES) {
          const moved = moveBoth(level, pair, dir);
          if (!seen.has(code(moved))) { seen.add(code(moved)); next.push([moved, first || dir]); }
        }
      }
      frontier = next;
    }
    return null;
  }

  function randomLevel() {
    const walls = [0, 1].map(() => {
      const set = new Set();
      const count = 7 + A.rand(4);
      while (set.size < count) set.add(A.rand(N * N));
      return set;
    });
    const free = (w, not = -1) => {
      let i;
      do { i = A.rand(N * N); } while (w.has(i) || i === not);
      return i;
    };
    const start = [free(walls[0]), free(walls[1])];
    const goal = [free(walls[0], start[0]), free(walls[1], start[1])];
    return { walls, start, goal };
  }

  /* Try random boards until one needs about as many moves as this level asks for. */
  function generate(number) {
    const wanted = Math.min(3 + number, 16);
    let pick = null;
    let gap = Infinity;
    for (let i = 0; i < 900 || !pick; i++) {
      const level = randomLevel();
      const found = solve(level, level.start);
      if (!found || found.depth < 1) continue;
      const miss = Math.abs(found.depth - wanted);
      if (miss < gap) { pick = { ...level, par: found.depth }; gap = miss; }
      if (miss <= 1) break;
    }
    return pick;
  }

  let state = 'idle';
  let best = A.store.get('mirror-twins');
  let number = best + 1;
  let level, pair, history;
  let clock = 0;
  let hint = null;
  let hinted = false;
  let winTimer = 0;

  const spot = (side, i) => ({
    x: ORIGINS[side].x + (i % N + 0.5) * CELL,
    y: ORIGINS[side].y + (Math.floor(i / N) + 0.5) * CELL,
  });

  function hud() {
    A.stat('s-level', number);
    A.stat('s-moves', history.length);
    A.stat('s-par', level.par);
    A.$('undo').disabled = state !== 'play' || !history.length;
    A.$('reset').disabled = state !== 'play' || !history.length;
    A.$('hint').disabled = state !== 'play';
  }

  /* Send both twins to their cells; instantly when a level first appears. */
  function place(jump) {
    pair.forEach((cell, side) => {
      const p = spot(side, cell);
      const b = bodies[side];
      if (jump || M.reduced()) { b.x.set(p.x); b.y.set(p.y); } else { b.x.to(p.x); b.y.to(p.y); }
    });
  }

  function load() {
    level = generate(number);
    pair = level.start.slice();
    history = [];
    hint = null;
    hinted = false;
    bodies.forEach((b) => { b.look = [0, 0]; b.hop.set(0); });
    fx.clear();
    place(true);
    hud();
  }

  function start() {
    clearTimeout(winTimer);
    state = 'play';
    hud();
    A.say('Level ' + number + '. Put both twins on their rings at the same time.');
  }

  function move(dir) {
    if (state !== 'play') return;
    const next = moveBoth(level, pair, dir);
    hint = null;
    // A blocked twin leans into the obstacle and springs back.
    const blocked = next.map((cell, side) => cell === pair[side]);
    bodies.forEach((b, side) => {
      const own = side ? MIRROR[dir] : dir;
      b.look = STEPS[own];
      if (blocked[side] && !M.reduced()) { b.x.velocity += STEPS[own][0] * 330; b.y.velocity += STEPS[own][1] * 330; }
    });
    if (blocked[0] && blocked[1]) {
      A.sound('bump');
      A.haptic(30);
      A.say('Both twins are blocked.');
      return;
    }
    history.push(pair);
    pair = next;
    place();
    A.sound(blocked[0] || blocked[1] ? 'tick' : 'move');
    A.haptic(8);
    hud();
    const home = pair.map((p, i) => p === level.goal[i]);
    if (home[0] && home[1]) win();
    else A.say(home[0] ? 'Left twin is home.' : home[1] ? 'Right twin is home.' : 'Moved ' + dir + '.');
  }

  function win() {
    state = 'clear';
    const firstTime = number > best;
    best = Math.max(best, number);
    A.store.set('mirror-twins', best);
    hud();
    const used = history.length;
    const par = level.par;
    const solved = number;
    const perfect = used <= par && !hinted;
    winTimer = setTimeout(() => {
      const c = A.colors();
      pair.forEach((cell, side) => {
        const p = spot(side, cell);
        fx.burst(p.x, p.y, [side ? c.azure : c.coral, '#ffd665', c.teal], { count: 30, speed: 240, gravity: 360, up: 130 });
        if (!M.reduced()) bodies[side].hop.velocity -= 330;
      });
      A.sound('win');
      A.haptic([15, 40, 30]);
      winTimer = setTimeout(() => {
        A.overlay({
          title: 'Together',
          text: 'Level ' + solved + ' solved.' + (hinted ? ' You used a hint.' : ''),
          button: 'Next level',
          stats: [['Your moves', used], ['Shortest', par]],
          badge: perfect ? 'Perfect' : firstTime ? 'New best' : '',
        }, () => { number += 1; load(); start(); });
      }, 800);
    }, 250);
  }

  function undo() {
    if (state !== 'play' || !history.length) return;
    pair = history.pop();
    hint = null;
    place();
    A.sound('tap');
    hud();
    A.say('Undone.');
  }

  function reset() {
    if (state !== 'play') return;
    pair = level.start.slice();
    history = [];
    hint = null;
    place();
    hud();
    A.say('Level reset.');
  }

  function showHint() {
    if (state !== 'play') return;
    const found = solve(level, pair);
    if (!found || !found.first) { A.say('No route from here. Try undo or reset.'); return; }
    hint = found.first;
    hinted = true;
    A.sound('tap');
    A.say('Hint: move ' + hint + '.');
  }

  function drawHint(c, side) {
    const dir = side ? MIRROR[hint] : hint;
    const b = bodies[side];
    const reach = 26 + (M.reduced() ? 0 : Math.sin(clock * 6) * 4);
    ctx.save();
    ctx.translate(b.x.value + STEPS[dir][0] * reach, b.y.value + STEPS[dir][1] * reach);
    ctx.rotate(Math.atan2(STEPS[dir][1], STEPS[dir][0]));
    ctx.beginPath();
    ctx.moveTo(-5, -9);
    ctx.lineTo(6, 0);
    ctx.lineTo(-5, 9);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = c.ink;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();
  }

  function draw(dt) {
    clock += dt;
    fx.step(dt);
    bodies.forEach((b) => { b.x.step(dt); b.y.step(dt); b.hop.step(dt); });
    const c = A.colors();
    ctx.fillStyle = c.paper;
    ctx.fillRect(0, 0, W, H);
    const tint = [c.coral, c.azure];

    ctx.strokeStyle = c.line;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.setLineDash([1, 11]);
    ctx.beginPath(); ctx.moveTo(W / 2, 28); ctx.lineTo(W / 2, H - 28); ctx.stroke();
    ctx.setLineDash([]);

    [0, 1].forEach((side) => {
      const o = ORIGINS[side];
      A.roundRect(ctx, o.x - 5, o.y - 5, BOARD + 10, BOARD + 10, 16);
      ctx.fillStyle = A.alpha(tint[side], c.dark ? 0.12 : 0.09);
      ctx.fill();
      for (let i = 0; i < N * N; i++) {
        const x = o.x + (i % N) * CELL;
        const y = o.y + Math.floor(i / N) * CELL;
        if (level.walls[side].has(i)) {
          // A raised stone: a shadow, a body and a lit top edge.
          A.roundRect(ctx, x + 4, y + 7, CELL - 8, CELL - 8, 11);
          ctx.fillStyle = c.dark ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.14)';
          ctx.fill();
          const stone = ctx.createLinearGradient(x, y, x, y + CELL);
          stone.addColorStop(0, c.dark ? '#6a6a72' : '#b9bbc6');
          stone.addColorStop(1, c.dark ? '#45454c' : '#8e909c');
          A.roundRect(ctx, x + 4, y + 3, CELL - 8, CELL - 8, 11);
          ctx.fillStyle = stone;
          ctx.fill();
        } else {
          A.roundRect(ctx, x + 2, y + 2, CELL - 4, CELL - 4, 10);
          ctx.fillStyle = c.bg;
          ctx.fill();
        }
      }
      const goal = spot(side, level.goal[side]);
      const on = pair[side] === level.goal[side];
      A.glow(ctx, goal.x, goal.y, CELL * 0.62, tint[side], on ? 0.55 : 0.22);
      ctx.strokeStyle = tint[side];
      ctx.lineWidth = 3;
      A.circle(ctx, goal.x, goal.y, CELL * 0.34 + (M.reduced() ? 0 : Math.sin(clock * 3) * 1.3));
      ctx.stroke();
    });

    bodies.forEach((b, side) => {
      const x = b.x.value;
      const y = b.y.value + b.hop.value;
      const vx = b.x.velocity;
      const vy = b.y.velocity + b.hop.velocity;
      // Squash and stretch along the way it is travelling.
      const stretch = Math.min(0.22, Math.hypot(vx, vy) / 2200);
      A.circle(ctx, b.x.value, b.y.value + 11, 10, 'rgba(0,0,0,0.12)');
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(vy, vx));
      ctx.scale(1 + stretch, 1 - stretch * 0.7);
      ctx.rotate(-Math.atan2(vy, vx));
      A.orb(ctx, 0, 0, CELL * 0.29, tint[side]);
      // Eyes look where it is heading; before the first move, toward the mirror.
      const lx = b.look[0] || b.look[1] ? b.look[0] : (side ? -1 : 1);
      const ly = b.look[1];
      const blink = !M.reduced() && (clock + side * 1.7) % 4.2 < 0.12;
      [-5, 5].forEach((dx) => {
        const ex = dx + lx * 2.6;
        const ey = -2.5 + ly * 2.6;
        if (blink) { ctx.fillStyle = '#ffffff'; ctx.fillRect(ex - 3, ey - 0.8, 6, 1.6); return; }
        A.circle(ctx, ex, ey, 3.6, '#ffffff');
        A.circle(ctx, ex + lx * 1.2, ey + ly * 1.2, 1.9, '#1d1d1f');
      });
      ctx.restore();
    });

    if (hint) [0, 1].forEach((side) => drawHint(c, side));
    fx.draw(ctx);
  }

  A.controls(view.el, {
    direction: move,
    key: (e) => {
      if (state !== 'play') return;
      const k = e.key.toLowerCase();
      if (k === 'z' || k === 'backspace') { e.preventDefault(); undo(); }
      if (k === 'r') { e.preventDefault(); reset(); }
      if (k === 'h') { e.preventDefault(); showHint(); }
    },
  });
  document.querySelectorAll('[data-dir]').forEach((b) => b.addEventListener('click', () => move(b.dataset.dir)));
  A.$('undo').addEventListener('click', undo);
  A.$('reset').addEventListener('click', reset);
  A.$('hint').addEventListener('click', showHint);

  load();
  A.overlay({
    title: 'Mirror Twins',
    text: 'Both twins obey you, but the right one mirrors left and right. Use the rocks to split them up.',
    button: number > 1 ? 'Continue at level ' + number : 'Start',
  }, start);
  A.loop(draw);
})();
