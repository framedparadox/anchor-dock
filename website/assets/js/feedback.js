/* Feedback — turns the form into a ready-written email in the visitor's own mail
   app, or copies it. Nothing is sent by the website. Without this script the
   form still posts to mailto:. */
(() => {
  'use strict';

  const form = document.getElementById('feedback-form');
  if (!form) return;

  const $ = (id) => document.getElementById(id);
  const address = form.getAttribute('action').replace('mailto:', '');
  const email = $('fb-email');
  const message = $('fb-message');
  const status = $('fb-status');
  const copy = $('fb-copy');

  form.noValidate = true;

  function check(input, error, ok) {
    $(error).hidden = ok;
    input.setAttribute('aria-invalid', String(!ok));
    input.closest('.field').classList.toggle('is-invalid', !ok);
    if (ok) input.removeAttribute('aria-describedby'); else input.setAttribute('aria-describedby', error);
    return ok;
  }
  const emailOk = () => check(email, 'fb-email-error', !email.value.trim() || email.validity.valid);
  const messageOk = () => check(message, 'fb-message-error', Boolean(message.value.trim()));

  function compose() {
    const data = new FormData(form);
    const lines = [String(data.get('Message')).trim(), ''];
    const name = String(data.get('Name')).trim();
    const from = String(data.get('Email')).trim();
    if (name) lines.push('Name: ' + name);
    if (from) lines.push('Email: ' + from);
    return { subject: 'Anchor ' + String(data.get('Type')).toLowerCase(), body: lines.join('\n').trim() };
  }

  function valid() {
    const a = emailOk();
    const b = messageOk();
    if (!a) email.focus(); else if (!b) message.focus();
    return a && b;
  }

  // Check a field once the visitor leaves it, and clear the warning as soon as it is fixed.
  email.addEventListener('blur', emailOk);
  email.addEventListener('input', () => { if (email.getAttribute('aria-invalid') === 'true') emailOk(); });
  message.addEventListener('input', () => { if (message.getAttribute('aria-invalid') === 'true') messageOk(); });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!valid()) return;
    const { subject, body } = compose();
    window.location.href = 'mailto:' + address + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
    status.textContent = 'Opening your mail app. Press send there to finish.';
  });

  if (navigator.clipboard && window.isSecureContext) {
    copy.hidden = false;
    copy.addEventListener('click', () => {
      if (!valid()) return;
      const { subject, body } = compose();
      navigator.clipboard.writeText('To: ' + address + '\nSubject: ' + subject + '\n\n' + body)
        .then(() => { status.textContent = 'Copied. Paste it into any mail app.'; })
        .catch(() => { status.textContent = 'Copying was blocked. Select the text and copy it instead.'; });
    });
  }
})();
