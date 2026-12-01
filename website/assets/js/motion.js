/* Motion — the few pieces of physics shared by the About page and the games.
   A spring starts from wherever the value is now, keeps its velocity when it is
   re-targeted, and can therefore be interrupted at any moment. */
(() => {
  'use strict';

  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => query.matches;

  /* response: roughly how long it takes to get there, in seconds.
     damping:  1 settles without overshoot; below 1 bounces. */
  function spring(value = 0, { response = 0.4, damping = 1, precision = 0.001 } = {}) {
    const stiffness = (2 * Math.PI / response) ** 2;
    const friction = 4 * Math.PI * damping / response;
    return {
      value,
      velocity: 0,
      target: value,
      /* Jump there with no motion. */
      set(v) { this.value = v; this.target = v; this.velocity = 0; return this; },
      /* Head there; pass a velocity to hand over from a gesture. */
      to(target, velocity) {
        this.target = target;
        if (velocity !== undefined) this.velocity = velocity;
        return this;
      },
      /* Advance by dt seconds. Returns true while still moving. */
      step(dt) {
        for (let left = Math.min(dt, 0.064); left > 0; left -= 1 / 240) {
          const h = Math.min(left, 1 / 240);
          this.velocity += (stiffness * (this.target - this.value) - friction * this.velocity) * h;
          this.value += this.velocity * h;
        }
        if (Math.abs(this.target - this.value) < precision && Math.abs(this.velocity) < precision * 10) {
          this.set(this.target);
          return false;
        }
        return true;
      },
    };
  }

  /* Where a flick would come to rest, using scroll-style deceleration. */
  const project = (velocity, rate = 0.996) => (velocity / 1000) * rate / (1 - rate);

  /* Resistance that grows the further past a limit you pull. */
  const rubberband = (over, size, k = 0.55) => (over * size * k) / (size + k * Math.abs(over));

  window.Motion = { spring, project, rubberband, reduced };
})();
