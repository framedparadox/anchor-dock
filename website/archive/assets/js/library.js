/* Asset library — a Quick Look style viewer for the screenshots, and the
   design.md preview. Without scripts every item is still an ordinary link. */
(() => {
  'use strict';

  /* ---------- design.md preview, fetched only when opened ---------- */
  const details = document.getElementById('design-preview');
  const target = document.getElementById('design-text');
  if (details && target) {
    let loaded = false;
    details.addEventListener('toggle', () => {
      if (!details.open || loaded) return;
      loaded = true;
      fetch('../design.md')
        .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); })
        .then((text) => { target.textContent = text; }) // textContent: shown as text, never run as markup
        .catch(() => {
          loaded = false;
          target.textContent = 'The preview could not be loaded. Use Open or Download above.';
        });
    });
  }

  /* ---------- Quick Look ---------- */
  const dialog = document.getElementById('quicklook');
  const links = Array.from(document.querySelectorAll('[data-quicklook]'));
  if (!dialog || !links.length || typeof dialog.showModal !== 'function') return;

  const image = dialog.querySelector('img');
  const title = dialog.querySelector('[data-ql-title]');
  const meta = dialog.querySelector('[data-ql-meta]');
  const download = dialog.querySelector('[data-ql-download]');
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  let index = 0;
  let closing = false;

  function show(i) {
    index = (i + links.length) % links.length;
    const link = links[index];
    const thumb = link.querySelector('img');
    image.src = link.getAttribute('href');
    image.alt = thumb.alt;
    title.textContent = link.dataset.title;
    meta.textContent = thumb.getAttribute('width') + ' × ' + thumb.getAttribute('height') + ' · ' + (index + 1) + ' of ' + links.length;
    download.href = link.getAttribute('href');
    download.setAttribute('aria-label', 'Download ' + link.dataset.title);
  }

  /* The transform that puts the large image back over its thumbnail. */
  function fromThumb() {
    const a = links[index].querySelector('img').getBoundingClientRect();
    const b = image.getBoundingClientRect();
    if (!a.width || !b.width || a.bottom < 0 || a.top > window.innerHeight) return 'scale(0.94)';
    const scale = a.width / b.width;
    const dx = a.left + a.width / 2 - (b.left + b.width / 2);
    const dy = a.top + a.height / 2 - (b.top + b.height / 2);
    return 'translate(' + dx + 'px, ' + dy + 'px) scale(' + scale + ')';
  }

  function open(i) {
    show(i);
    dialog.showModal();
    document.documentElement.classList.add('menu-open');
    const grow = () => {
      if (calm.matches || !image.animate) return;
      image.animate([{ transform: fromThumb(), opacity: 0.4 }, { transform: 'none', opacity: 1 }],
        { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    };
    if (image.complete) grow(); else image.addEventListener('load', grow, { once: true });
  }

  /* Leave the way it came. */
  function close() {
    if (closing || !dialog.open) return;
    const done = () => {
      closing = false;
      dialog.classList.remove('is-closing');
      dialog.close();
      document.documentElement.classList.remove('menu-open');
      links[index].focus({ preventScroll: true });
    };
    if (calm.matches || !image.animate) { done(); return; }
    closing = true;
    dialog.classList.add('is-closing');
    const out = image.animate([{ transform: 'none', opacity: 1 }, { transform: fromThumb(), opacity: 0 }],
      { duration: 280, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' });
    out.onfinish = done;
    out.oncancel = done;
  }

  function step(by) {
    show(index + by);
    if (!calm.matches && image.animate) {
      image.animate([{ transform: 'translateX(' + by * 36 + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    }
  }

  links.forEach((link, i) => link.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    open(i);
  }));
  dialog.querySelector('[data-ql-close]').addEventListener('click', close);
  dialog.querySelector('[data-ql-prev]').addEventListener('click', () => step(-1));
  dialog.querySelector('[data-ql-next]').addEventListener('click', () => step(1));
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog || e.target.classList.contains('quicklook__stage')) close(); });
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  });

  // Swipe sideways on touch screens.
  let startX = null;
  image.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') startX = e.clientX; });
  image.addEventListener('pointerup', (e) => {
    if (startX === null) return;
    const dx = e.clientX - startX;
    startX = null;
    if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
  });
  image.addEventListener('pointercancel', () => { startX = null; });
})();
