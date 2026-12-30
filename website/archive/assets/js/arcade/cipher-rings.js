/* Cipher Rings — line up every notch to open the lock. Turning one ring can drag another.
   Rings follow the finger while dragged, then settle into the nearest notch,
   carrying the speed of the flick. */
(() => {
  'use strict';
  const A = window.Arcade;
  const M = window.Motion;
  const SIZE = 560;
  const MID = SIZE / 2;
  const INNER = 50;
  const OUTER = 266;
  const POSITIONS = 8;
  const TURN = (Math.PI * 2) / POSITIONS;
  const RING_COLORS = ['coral', 'rose', 'violet', 'azure', 'teal', 'coral'];

  const view = A.canvas(A.$('board'), SIZE, SIZE);
  const ctx = view.ctx;
  const fx = A.effects();
  const shackle = M.spring(0, { response: 0.45, damping: 0.55 });

  const mod = (v) => ((v % POSITIONS) + POSITIONS) % POSITIONS;

  /* A move turns ring i by d (+1 clockwise, -1 anticlockwise) and drags its linked ring. */
  function apply(turns, links, i, d) {
    const next = turns.slice();
    next[i] += d;
    const link = links[i];
    if (link) next[link.to] += d * link.dir;
    return next;
  }

  /* The whole lock as one number: three bits per ring. */
  const encode = (turns) => turns.reduce((code, t, i) => code | (mod(t) << (3 * i)), 0);
  function shift(code, i, d) {
    const at = 3 * i;
    return (code & ~(7 << at)) | (((((code >> at) & 7) + d) & 7) << at);
  }
  function moveCode(code, links, i, d) {
    const next = shift(code, i, d);
    return links[i] ? shift(next, links[i].to, d * links[i].dir) : next;
  }

  /* Fewest moves from the solved lock to every position. Each move can be undone,
     so it is also the fewest moves needed to solve from there. */
  function distances(links) {
    const n = links.length;
    const dist = new Int16Array(1 << (3 * n)).fill(-1);
    const queue = new Int32Array(dist.length);
    dist[0] = 0;
    let head = 0;
    let tail = 1;
    while (head < tail) {
      const code = queue[head++];
      for (let i = 0; i < n; i++) {
        for (const d of [1, -1]) {
          const next = moveCode(code, links, i, d);
          if (dist[next] < 0) { dist[next] = dist[code] + 1; queue[tail++] = next; }
        }
      }
    }
    return dist;
  }

  /* Scramble a solved lock with real moves, so every puzzle has a solution. */
  function generate(level) {
    const n = Math.min(3 + Math.floor((level - 1) / 2), 6);
    const links = new Array(n).fill(null);
    const order = [...Array(n).keys()].sort(() => Math.random() - 0.5);
    order.slice(0, Math.min(n, level)).forEach((i) => {
      const to = (i + 1 + A.rand(n - 1)) % n;
      links[i] = { to, dir: Math.random() < 0.5 ? 1 : -1 };
    });
    const moves = Math.min(3 + level, 16);
    let turns;
    do {
      turns = new Array(n).fill(0);
      let last = null;
      for (let m = 0; m < moves; m++) {
        let i, d;
        do { i = A.rand(n); d = Math.random() < 0.5 ? 1 : -1; } while (last && last[0] === i && last[1] === -d);
        turns = apply(turns, links, i, d);
        last = [i, d];
      }
    } while (turns.every((t) => mod(t) === 0));
    return { turns: turns.map(mod), links };
  }

  let state = 'idle';
  let best = A.store.get('cipher-rings');
  let level = best + 1;
  let links, turns, rings, startTurns, history, dist, target, selected, moves;
  let drag = null;
  let hint = null;
  let hinted = false;
  let clock = 0;
  let openTimer = 0;

  const makeSprings = (values) => values.map((v) => M.spring(v, { response: 0.38, damping: 0.74 }));

  function hud() {
    A.stat('s-lock', level);
    A.stat('s-moves', moves);
    A.stat('s-par', target);
    A.$('undo').disabled = state !== 'play' || !history.length;
    A.$('reset').disabled = state !== 'play' || !history.length;
    A.$('hint').disabled = state !== 'play';
    Array.from(A.$('links').querySelectorAll('button')).forEach((b, i) => b.setAttribute('aria-pressed', String(i === selected)));
  }

  function describeLinks() {
    const list = A.$('links');
    list.textContent = '';
    const css = getComputedStyle(document.documentElement);
    links.forEach((link, i) => {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      const dot = document.createElement('i');
      dot.style.setProperty('--c', css.getPropertyValue('--' + RING_COLORS[i]));
      button.append(dot, link
        ? 'Ring ' + (i + 1) + ' drags ring ' + (link.to + 1) + (link.dir > 0 ? ' the same way' : ' the opposite way')
        : 'Ring ' + (i + 1) + ' turns alone');
      button.addEventListener('click', () => { selected = i; A.sound('tick'); hud(); });
      li.appendChild(button);
      list.appendChild(li);
    });
  }

  function load() {
    const puzzle = generate(level);
    links = puzzle.links;
    turns = puzzle.turns.slice();
    rings = makeSprings(turns);
    startTurns = turns.slice();
    history = [];
    moves = 0;
    selected = 0;
    hint = null;
    hinted = false;
    dist = distances(links);
    target = dist[encode(turns)];
    shackle.set(0);
    fx.clear();
    describeLinks();
    hud();
  }

  function start() {
    clearTimeout(openTimer);
    state = 'play';
    hud();
    A.say('Lock ' + level + '. Bring every notch to the top. Ring 1 is the innermost.');
  }

  /* Send every ring toward where the rules say it now belongs. */
  function settle(velocity, i) {
    rings.forEach((s, r) => {
      let v;
      if (velocity !== undefined && r === i) v = velocity;
      else if (velocity !== undefined && links[i] && links[i].to === r) v = velocity * links[i].dir;
      if (M.reduced()) s.set(turns[r]); else s.to(turns[r], v);
    });
  }

  /* Turn ring i by a number of notches. Each notch is one move. */
  function turn(i, steps, { record = true, velocity } = {}) {
    if (state !== 'play' || !steps) return;
    const d = Math.sign(steps);
    for (let s = 0; s < Math.abs(steps); s++) turns = apply(turns, links, i, d);
    selected = i;
    hint = null;
    if (record) { history.push([i, steps]); moves += Math.abs(steps); }
    settle(velocity, i);
    A.sound('tick');
    A.haptic(8);
    hud();
    if (turns.every((t) => mod(t) === 0)) { solve(); return; }
    const off = turns.filter((t) => mod(t) !== 0).length;
    A.say('Ring ' + (i + 1) + ' turned. ' + off + ' of ' + turns.length + ' notches still out of line.');
  }

  function solve() {
    state = 'clear';
    const firstTime = level > best;
    best = Math.max(best, level);
    A.store.set('cipher-rings', best);
    hud();
    const used = moves;
    const goal = target;
    const solved = level;
    const perfect = used <= goal && !hinted;
    openTimer = setTimeout(() => {
      shackle.to(1);
      if (M.reduced()) shackle.set(1);
      const c = A.colors();
      fx.burst(MID, MID, [c.teal, '#ffd665', c.violet, c.rose], { count: 70, speed: 460, life: 1.1 });
      A.sound('win');
      A.haptic([15, 40, 30]);
      openTimer = setTimeout(() => {
        A.overlay({
          title: 'Unlocked',
          text: 'Lock ' + solved + ' is open.' + (hinted ? ' You used a hint.' : ''),
          button: 'Next lock',
          stats: [['Your moves', used], ['Shortest', goal]],
          badge: perfect ? 'Perfect' : firstTime ? 'New best' : '',
        }, () => { level += 1; load(); start(); });
      }, 850);
    }, 350);
  }

  function undo() {
    if (state !== 'play' || !history.length) return;
    const [i, steps] = history.pop();
    moves -= Math.abs(steps);
    turn(i, -steps, { record: false });
  }

  function reset() {
    if (state !== 'play') return;
    turns = startTurns.slice();
    history = [];
    moves = 0;
    hint = null;
    settle();
    hud();
    A.say('Lock reset.');
  }

  /* One move that is on a shortest route from here. */
  function showHint() {
    if (state !== 'play') return;
    const code = encode(turns);
    for (let i = 0; i < links.length; i++) {
      for (const d of [1, -1]) {
        if (dist[moveCode(code, links, i, d)] === dist[code] - 1) {
          hint = { i, d };
          hinted = true;
          selected = i;
          hud();
          A.sound('tap');
          A.say('Hint: turn ring ' + (i + 1) + (d > 0 ? ' clockwise.' : ' anticlockwise.'));
          return;
        }
      }
    }
  }

  const band = () => (OUTER - INNER) / links.length;
  const radiusOf = (i) => INNER + band() * (i + 0.5);

  function arc(radius, from, to, width, style) {
    ctx.beginPath();
    ctx.arc(MID, MID, radius, from, to);
    ctx.lineWidth = width;
    ctx.strokeStyle = style;
    ctx.stroke();
  }

  function draw(dt) {
    clock += dt;
    rings.forEach((s) => s.step(dt));
    shackle.step(dt);
    fx.step(dt);

    const c = A.colors();
    ctx.fillStyle = c.paper;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.save();
    fx.offset(ctx);
    ctx.lineCap = 'round';

    // The keyway every notch has to reach.
    A.roundRect(ctx, MID - 17, MID - OUTER - 6, 34, OUTER - INNER + 14, 17);
    ctx.fillStyle = A.alpha(c.teal, c.dark ? 0.16 : 0.14);
    ctx.fill();

    const width = Math.min(46, band() * 0.7);
    const link = links[selected];
    rings.forEach((spring, i) => {
      const radius = radiusOf(i);
      const gap = Math.min(0.6, (width * 0.5 + 9) / radius);
      const angle = -Math.PI / 2 + spring.value * TURN;
      const from = angle + gap;
      const to = angle - gap + Math.PI * 2;
      const color = c[RING_COLORS[i]];
      const active = i === selected;
      const linked = link && link.to === i;

      // The groove the ring sits in, then the ring: lit from above.
      arc(radius, 0, Math.PI * 2, width + 6, c.dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.045)');
      arc(radius + 3, from, to, width, c.dark ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.14)');
      const metal = ctx.createLinearGradient(MID - radius, MID - radius, MID + radius, MID + radius);
      metal.addColorStop(0, A.shade(color, 0.34));
      metal.addColorStop(0.5, color);
      metal.addColorStop(1, A.shade(color, -0.3));
      ctx.globalAlpha = active || linked ? 1 : 0.62;
      arc(radius, from, to, width, metal);
      arc(radius - width * 0.28, from + 0.02, to - 0.02, 1.5, 'rgba(255,255,255,0.4)');
      for (let k = 1; k < POSITIONS; k++) {
        const a = angle + k * TURN;
        A.circle(ctx, MID + Math.cos(a) * radius, MID + Math.sin(a) * radius, 2.6, 'rgba(255,255,255,0.55)');
      }
      ctx.globalAlpha = 1;

      if (active || linked) {
        ctx.setLineDash(active ? [] : [4, 8]);
        arc(radius + width / 2 + 2.5, from, to, 2, active ? c.ink : c.ink2);
        ctx.setLineDash([]);
      }

      // The notch carries the ring's number, and turns green when it is home.
      const aligned = mod(turns[i]) === 0 && !(drag && drag.moved);
      const nx = MID + Math.cos(angle) * radius;
      const ny = MID + Math.sin(angle) * radius;
      const dot = Math.min(13, width * 0.36);
      if (aligned) A.glow(ctx, nx, ny, dot * 2.6, c.teal, 0.55);
      A.circle(ctx, nx, ny, dot, aligned ? c.teal : '#ffffff');
      ctx.lineWidth = 2;
      ctx.strokeStyle = aligned ? '#ffffff' : color;
      ctx.stroke();
      ctx.fillStyle = aligned ? '#ffffff' : '#1d1d1f';
      ctx.font = '700 ' + Math.round(dot + 1) + 'px ' + c.font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), nx, ny + 0.5);
    });

    if (hint) {
      const radius = radiusOf(hint.i);
      const sweep = M.reduced() ? 0.5 : (clock * 0.9) % 1;
      const head = -Math.PI / 2 + Math.PI / 2 * hint.d + hint.d * sweep * 0.7;
      ctx.globalAlpha = M.reduced() ? 1 : Math.sin(sweep * Math.PI);
      arc(radius, Math.min(head, head - hint.d * 0.6), Math.max(head, head - hint.d * 0.6), 7, '#ffffff');
      const tx = MID + Math.cos(head + hint.d * 0.12) * radius;
      const ty = MID + Math.sin(head + hint.d * 0.12) * radius;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      [-1, 1].forEach((side) => ctx.lineTo(MID + Math.cos(head) * (radius + side * 13), MID + Math.sin(head) * (radius + side * 13)));
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // The padlock in the middle lifts its shackle when the last notch lands.
    const open = shackle.value;
    const lockColor = state === 'clear' ? c.teal : c.ink2;
    ctx.lineWidth = 5;
    ctx.strokeStyle = lockColor;
    ctx.beginPath();
    ctx.moveTo(MID - 9, MID - 1);
    ctx.lineTo(MID - 9, MID - 10 - open * 9);
    ctx.arc(MID, MID - 10 - open * 9, 9, Math.PI, 0);
    ctx.lineTo(MID + 9, MID - 1 - open * 12);
    ctx.stroke();
    A.roundRect(ctx, MID - 16, MID - 2, 32, 26, 7);
    ctx.fillStyle = lockColor;
    ctx.fill();
    A.circle(ctx, MID, MID + 9, 3.6, c.paper);
    ctx.fillStyle = c.paper;
    ctx.fillRect(MID - 1.6, MID + 10, 3.2, 7);

    fx.draw(ctx);
    ctx.restore();
  }

  /* ---------- Drag to turn, or tap a side ---------- */
  const angleAt = (p) => Math.atan2(p.y - MID, p.x - MID);

  view.el.addEventListener('pointerdown', (e) => {
    if (state !== 'play' || e.button !== 0 || drag) return;
    const p = view.point(e);
    const r = Math.hypot(p.x - MID, p.y - MID);
    const i = Math.floor((r - INNER) / band());
    if (i < 0 || i >= links.length) return;
    view.el.setPointerCapture(e.pointerId);
    selected = i;
    hint = null;
    drag = { id: e.pointerId, i, r, last: angleAt(p), total: 0, moved: false, right: p.x >= MID, notch: 0, trail: [[performance.now(), 0]] };
    hud();
  });

  view.el.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const a = angleAt(view.point(e));
    let step = a - drag.last;
    if (step > Math.PI) step -= Math.PI * 2;
    if (step < -Math.PI) step += Math.PI * 2;
    drag.last = a;
    drag.total += step;
    if (!drag.moved && Math.abs(drag.total) * drag.r < 7) return;
    drag.moved = true;
    view.el.classList.add('is-dragging');
    const offset = drag.total / TURN;
    // The linked ring follows live, so the connection can be seen before letting go.
    rings.forEach((s, r) => {
      const link = links[drag.i];
      if (r === drag.i) s.set(turns[r] + offset);
      else if (link && link.to === r) s.set(turns[r] + offset * link.dir);
    });
    const notch = Math.round(offset);
    if (notch !== drag.notch) { drag.notch = notch; A.sound('tick'); A.haptic(5); }
    drag.trail.push([performance.now(), offset]);
    if (drag.trail.length > 6) drag.trail.shift();
  });

  function drop(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    view.el.classList.remove('is-dragging');
    if (e.type === 'pointercancel') { settle(); return; }
    if (!d.moved) { turn(d.i, d.right ? 1 : -1); return; }
    const [t0, v0] = d.trail[0];
    const [t1, v1] = d.trail[d.trail.length - 1];
    const velocity = performance.now() - t1 < 80 && t1 > t0 ? ((v1 - v0) / (t1 - t0)) * 1000 : 0;
    const raw = Math.round(d.total / TURN + M.project(velocity, 0.99));
    // Whole revolutions change nothing, so count the shortest way to the same notch.
    let steps = mod(raw);
    if (steps > POSITIONS / 2) steps -= POSITIONS;
    const whole = raw - steps;
    rings[d.i].value -= whole;
    if (links[d.i]) rings[links[d.i].to].value -= whole * links[d.i].dir;
    if (steps) turn(d.i, steps, { velocity }); else settle(velocity, d.i);
  }
  view.el.addEventListener('pointerup', drop);
  view.el.addEventListener('pointercancel', drop);

  document.addEventListener('keydown', (e) => {
    if (A.keyIsForPage(e) || state !== 'play') return;
    const k = e.key.toLowerCase();
    const count = links.length;
    if (k === 'arrowup' || k === 'w') selected = (selected + 1) % count;
    else if (k === 'arrowdown' || k === 's') selected = (selected + count - 1) % count;
    else if (k === 'arrowright' || k === 'd') turn(selected, 1);
    else if (k === 'arrowleft' || k === 'a') turn(selected, -1);
    else if (k === 'z' || k === 'backspace') undo();
    else if (k === 'r') reset();
    else if (k === 'h') showHint();
    else return;
    e.preventDefault();
    if (k === 'arrowup' || k === 'arrowdown' || k === 'w' || k === 's') {
      hud();
      A.say('Ring ' + (selected + 1) + ' selected.');
    }
  });
  A.$('undo').addEventListener('click', undo);
  A.$('reset').addEventListener('click', reset);
  A.$('hint').addEventListener('click', showHint);

  load();
  A.overlay({
    title: 'Cipher Rings',
    text: 'Bring every notch to the top. Drag a ring and watch which other ring moves with it.',
    button: level > 1 ? 'Continue at lock ' + level : 'Start',
  }, start);
  A.loop(draw);
})();
