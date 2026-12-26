// Text from the database is only ever inserted through html`...`, which escapes it.
const escapeHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const html = (parts, ...values) => parts.reduce((out, part, i) => out + escapeHtml(values[i - 1]) + part);
// Escaping does not make a javascript: link safe, so only web links and same-site paths are allowed through.
const safeUrl = u => (/^(https?:\/\/|\/(?!\/))/i.test(u) ? u : '#');

const token = () => localStorage.getItem('authToken');
async function api(path, options = {}) {
  const headers = { ...(options.body && { 'Content-Type': 'application/json' }), ...(token() && { Authorization: `Bearer ${token()}` }) };
  const response = await fetch(`/${path}`, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && token() && path !== 'login') { localStorage.removeItem('authToken'); showAdminSections(); }
  if (!response.ok) throw new Error(data.message || 'Something went wrong.');
  return data;
}

function showAdminSections() {
  document.querySelectorAll('.admin-only').forEach(s => { s.style.display = token() ? 'block' : 'none'; });
}

// Each list on the site: where it goes, what it loads, how one item looks.
const lists = {
  'events-container': ['events', 'No upcoming events at the moment.', e => html`
    <div class="event"><h3>${e.title}</h3><p>${e.description}</p>
    <p><strong>Date:</strong> ${new Date(e.date).toLocaleString()}</p>
    <p><strong>Attendees:</strong> ${(e.attendees || []).join(', ')}</p></div>`],
  'members-container': ['members', 'No members found.', m => html`
    <div class="member"><h3>${m.name}</h3><p><strong>Role:</strong> ${m.role}</p>` + (m.contact ? html`<p><strong>Contact:</strong> ${m.contact}</p>` : '') + '</div>'],
  'workshops-container': ['workshops', 'No upcoming workshops.', w => html`
    <div class="workshop"><h3>${w.title}</h3><p>${w.description}</p>
    <p><strong>Speaker:</strong> ${w.speaker}</p><p><strong>Date:</strong> ${new Date(w.date).toLocaleString()}</p></div>`],
  'blogs-container': ['blogs', 'No blog posts available.', b => html`
    <div class="blog-post"><h3>${b.title}</h3><p>${b.content}</p><p><em>Posted on: ${new Date(b.createdAt).toLocaleDateString()}</em></p></div>`],
};
async function load(id) {
  const box = document.getElementById(id);
  if (!box) return;
  const [path, empty, item] = lists[id];
  try {
    const rows = await api(path);
    box.innerHTML = rows.length ? rows.map(item).join('') : html`<p>${empty}</p>`;
  } catch { box.innerHTML = '<p>This list could not be loaded. Please reload the page.</p>'; }
}
async function loadResources() {
  const downloads = document.getElementById('resources-container'), links = document.getElementById('links-container');
  if (!downloads) return;
  try {
    const r = await api('resources');
    downloads.innerHTML = r.downloads.length ? r.downloads.map(d => html`<div class="download"><h4>${d.title}</h4><a href="${safeUrl(d.link)}" download>${d.filename}</a></div>`).join('') : '<p>No downloadable content available.</p>';
    if (links) links.innerHTML = r.links.length ? r.links.map(l => html`<li><a href="${safeUrl(l.url)}" target="_blank" rel="noopener">${l.title}</a></li>`).join('') : '<p>No curated links available.</p>';
  } catch { downloads.innerHTML = '<p>Resources could not be loaded. Please reload the page.</p>'; }
}
async function loadLatestUpdates() {
  const carousel = document.querySelector('.carousel');
  if (!carousel) return;
  try {
    const updates = await api('latest-updates');
    carousel.innerHTML = updates.length ? updates.map(u => html`<div class="carousel-item"><h3>${u.title}</h3><p>${u.description}</p></div>`).join('') : '<p>No updates available.</p>';
  } catch { carousel.innerHTML = '<p>Updates could not be loaded.</p>'; }
}

// Each form: where it posts, which fields it sends, what to refresh afterwards.
const value = id => document.getElementById(id).value;
const fields = (...ids) => () => Object.fromEntries(ids.map(id => [id, value(id)]));
const forms = {
  'member-form': ['members', fields('name', 'contact', 'role'), () => load('members-container')],
  'event-form': ['events', () => ({ ...fields('title', 'description', 'date')(), attendees: value('attendees').split(',').map(a => a.trim()).filter(Boolean) }), () => load('events-container')],
  'workshop-form': ['workshops', fields('title', 'description', 'speaker', 'date'), () => load('workshops-container')],
  'blog-form': ['blogs', fields('title', 'content'), () => load('blogs-container')],
  'contact-form': ['contact', fields('name', 'email', 'subject', 'message')],
  'newsletter-form': ['subscribe', () => ({ email: value('newsletter-email') })],
  'login-form': ['login', fields('username', 'password'), r => { localStorage.setItem('authToken', r.token); window.location.href = 'members.html'; }],
};
function wireForms() {
  for (const [id, [path, body, after]] of Object.entries(forms)) {
    const form = document.getElementById(id);
    if (!form) continue;
    form.addEventListener('submit', async e => {
      e.preventDefault();
      try {
        const result = await api(path, { method: 'POST', body: JSON.stringify(body()) });
        if (id !== 'login-form') alert(result.message);
        form.reset();
        after?.(result);
      } catch (error) { alert(error.message); }
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('dark-mode-toggle')?.addEventListener('click', () => {
    document.querySelectorAll('body, header, nav, footer').forEach(el => el.classList.toggle('dark-mode'));
  });
  showAdminSections();
  wireForms();
  Object.keys(lists).forEach(load);
  loadResources();
  loadLatestUpdates();
});
