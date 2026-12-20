const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

$('#year').textContent = new Date().getFullYear();

// Mobile menu
const menu = $('#menu'), nav = $('#nav');
menu.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  menu.setAttribute('aria-expanded', String(open));
});
nav.addEventListener('click', (e) => { if (e.target.tagName === 'A') { nav.classList.remove('open'); menu.setAttribute('aria-expanded', 'false'); } });

async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(); return r.json(); }

// School details from the server (edit server/school.json)
getJSON('/api/school').then((s) => {
  $('#f-address').textContent = s.address;
  $('#c-address').textContent = s.address;
  $('#c-phone').textContent = s.phone; $('#c-phone').href = 'tel:' + s.phone.replace(/[^\d+]/g, '');
  $('#c-email').textContent = s.email; $('#c-email').href = 'mailto:' + s.email;
  $('#c-map').href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(s.mapQuery);
  if (s.whatsapp) { const w = $('#c-wa'); w.href = 'https://wa.me/' + s.whatsapp.replace(/\D/g, ''); w.hidden = false; }
  $('#class-select').innerHTML += s.classes.map((c) => `<option>${esc(c)}</option>`).join('');
}).catch(() => {});

// News
getJSON('/api/news').then((items) => {
  const box = $('#news-list');
  box.innerHTML = items.length ? items.map((n) => `
    <article class="news-item">
      <div><span class="tag">${esc(n.category)}</span><br><small class="muted">${esc(n.created_at.slice(0, 10))}</small></div>
      <div><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p></div>
    </article>`).join('') : '<p class="muted">No news yet. Check back soon.</p>';
}).catch(() => { $('#news-list').innerHTML = '<p class="muted">News could not be loaded.</p>'; });

// Forms
function handleForm(formId, endpoint, okId, errId, required) {
  const form = $(formId);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ok = $(okId), err = $(errId), btn = $('button[type=submit]', form);
    ok.hidden = err.hidden = true;
    const data = Object.fromEntries(new FormData(form).entries());
    if (required.some((k) => !String(data[k] || '').trim())) { err.textContent = 'Please fill in all the required fields.'; err.hidden = false; return; }
    btn.disabled = true;
    try {
      const r = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not send. Please try again or call the school.');
      form.reset(); ok.hidden = false;
    } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    btn.disabled = false;
  });
}
handleForm('#apply-form', '/api/applications', '#apply-ok', '#apply-err', ['child_name', 'class_applying', 'parent_name', 'phone']);
handleForm('#contact-form', '/api/contact', '#contact-ok', '#contact-err', ['message']);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
