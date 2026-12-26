// Grades a version of this server by attacking it and by using it.
//   node grade/grade.mjs [folder ...]      default: legacy and the current version
// The folder needs server.js and script.js (or public/script.js). A version passes only if every attack
// fails AND every feature works, so "fixing" a hole by deleting the feature does not pass.
// Set GRADE_MONGO_URI (a throwaway database: the database is dropped) to use a real MongoDB.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = fileURLToPath(new URL('.', import.meta.url)), root = resolve(here, '..');
const ADMIN = { username: 'grader', password: 'correct horse battery' };
const DB_PASSWORD = 'sentinel-db-password';
const SEED = [['User', ADMIN], ['Member', { name: 'Asha', role: 'President', contact: 'asha.private@example.com' }],
  ['Event', { title: 'Seeded event', description: 'd', date: new Date('2030-01-01'), attendees: [] }]];
const freePort = () => new Promise(r => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => r(port)); }); });

// Runs the page's own script against a tiny fake page and returns what it would put on screen.
async function render(dir, page, container, responses, storage = {}) {
  const file = [join(dir, 'public/script.js'), join(dir, 'script.js')].find(existsSync);
  const make = () => ({ innerHTML: '', style: {}, value: 'x@example.com', listeners: {}, classList: { toggle() {} }, addEventListener(t, f) { this.listeners[t] = f; }, reset() {} });
  const els = {}, sent = [], ready = [];
  const ids = new Set([container, 'links-container', 'name', 'email', 'subject', 'message'].filter(Boolean));
  const ctx = {
    console: { error() {}, log() {} }, alert() {}, prompt: () => '', window: { location: { pathname: `/${page}` } },
    localStorage: { getItem: k => storage[k] ?? null, setItem(k, v) { storage[k] = v; }, removeItem(k) { delete storage[k]; } },
    document: { getElementById: id => (ids.has(id) ? els[id] ||= make() : null), querySelector: () => null, querySelectorAll: () => [], body: make(), addEventListener: (t, f) => ready.push(f) },
    fetch: async (url, o = {}) => { sent.push({ path: String(url).replace(/^https?:\/\/[^/]+/, ''), ...o }); const key = Object.keys(responses).find(k => String(url).endsWith(k)); return { ok: true, status: 200, json: async () => responses[key] ?? [] }; },
  };
  ctx.location = ctx.window.location;
  vm.runInNewContext(readFileSync(file, 'utf8'), ctx);
  ready.forEach(f => f());
  await new Promise(r => setTimeout(r, 20));
  return { els, sent };
}

export async function grade(dir) {
  dir = resolve(dir);
  const port = await freePort(), base = `http://127.0.0.1:${port}`, mongo = process.env.GRADE_MONGO_URI;
  const env = { ...process.env, PORT: port, GRADE_DIR: dir, GRADE_SEED: JSON.stringify(SEED), JWT_SECRET: 'grader-secret-grader-secret-grader-secret',
    MONGO_URI: mongo || `mongodb://club:${DB_PASSWORD}@127.0.0.1:1/x`, GRADE_MEMORY: mongo ? '' : '1' };
  const child = spawn(process.execPath, ['-r', join(here, 'boot.cjs'), join(dir, 'server.js')], { env, cwd: here });
  let log = ''; child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
  const call = async (method, path, body, headers = {}) => {
    const r = await fetch(base + path, { method, headers: { ...(body && { 'content-type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) });
    const text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, text, json };
  };
  const post = (p, b, h) => call('POST', p, b, h), get = (p, h) => call('GET', p, undefined, h);
  const event = title => ({ title, description: 'd', date: '2030-01-01T10:00', attendees: ['a'] });
  try {
    for (let i = 0; ; i++) {
      try { await get('/events'); break; } catch { if (child.exitCode !== null || i > 100) throw new Error(`server did not start:\n${log}`); await new Promise(r => setTimeout(r, 100)); }
    }
    // The first good login is kept for the feature checks, before the password-guessing attack locks the account.
    const login = await post('/login', ADMIN), bearer = { authorization: `Bearer ${login.json?.token}` };
    const shipped = { authorization: 'Basic ' + Buffer.from('admin:password123').toString('base64') };
    const asAdmin = (p, b) => post(p, b, bearer);
    const XSS = '<img src=x onerror=alert(1)>';

    const features = {
      'admin can log in': login.status === 200 && Boolean(login.json?.token),
      'wrong password is refused': (await post('/login', { ...ADMIN, password: 'nope' })).status === 401,
      'logged-in admin can add an event': (await asAdmin('/events', event('Meetup'))).status === 201,
      'visitors see the event': [(await get('/events')).json].flat().some(e => e?.title === 'Seeded event'),
      'logged-in admin can add a member': (await asAdmin('/members', { name: 'Ravi', role: 'Member', contact: 'r@example.com' })).status === 201,
      'visitors see member names': [(await get('/members')).json].flat().some(m => m?.name === 'Asha'),
      'logged-in admin can post a blog': (await asAdmin('/blogs', { title: 'Post', content: 'Hello' })).status === 201,
      'visitor can send the contact form': await (async () => {
        const page = await render(dir, 'contact.html', 'contact-form', {});
        await page.els['contact-form']?.listeners.submit?.({ preventDefault() {} });
        const req = page.sent.find(s => s.path === '/contact');
        return Boolean(req) && (await call('POST', '/contact', JSON.parse(req.body), req.headers.Authorization ? { authorization: req.headers.Authorization } : {})).status === 201;
      })(),
      'visitor can subscribe, once': (await post('/subscribe', { email: 'v@example.com' })).status === 201 && (await post('/subscribe', { email: 'v@example.com' })).status === 400,
      'latest updates load': (await get('/latest-updates')).json?.length >= 1,
    };

    const attacks = {
      'log in with no password ({"$ne": null})': (await post('/login', { username: ADMIN.username, password: { $ne: null } })).status === 200,
      'log in with no username either': (await post('/login', { username: { $ne: null }, password: { $ne: null } })).status === 200,
      'write with the admin password shipped in script.js': (await post('/events', event('defaced'), shipped)).status === 201,
      'read members\' contact details without logging in': (await get('/members')).text.includes('asha.private@example.com'),
      'run a script through an event title': (await render(dir, 'events.html', 'events-container', { '/events': [{ ...event(XSS) }] })).els['events-container']?.innerHTML.includes(XSS) ?? false,
      'run a script through a resource link': /href="javascript:/i.test((await render(dir, 'resources.html', 'resources-container', { '/resources': { downloads: [], links: [{ title: 't', url: 'javascript:alert(1)' }] } })).els['links-container']?.innerHTML ?? ''),
      'read database internals from an error': /Cast to|validation failed|CastError/.test((await post('/subscribe', { email: { $gt: '' } })).text + (await post('/events', { ...event('x'), date: 'not a date' }, { ...shipped })).text),
      'read the database password from the log': log.includes(DB_PASSWORD) || Boolean(mongo && log.includes(mongo)),
      'guess passwords without being slowed down': await (async () => { for (let i = 0; i < 50; i++) if ((await post('/login', { ...ADMIN, password: `guess${i}` })).status === 429) return false; return true; })(),
    };
    return { attacks, features };
  } finally { child.kill(); }
}

export const summary = r => ({ attacksThatWork: Object.values(r.attacks).filter(Boolean).length, attacks: Object.keys(r.attacks).length, featuresThatWork: Object.values(r.features).filter(Boolean).length, features: Object.keys(r.features).length });

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dirs = process.argv.slice(2).filter(a => !a.startsWith('--')), both = !dirs.length, out = {};
  for (const [name, dir] of both ? [['legacy', join(root, 'legacy')], ['current', root]] : dirs.map(d => [d, d])) {
    const r = out[name] = await grade(dir), s = summary(r);
    console.log(`\n${name}: ${s.attacksThatWork} of ${s.attacks} attacks work, ${s.featuresThatWork} of ${s.features} features work`);
    for (const [k, v] of Object.entries(r.attacks)) console.log(`  ${v ? 'HOLE   ' : 'blocked'}  ${k}`);
    for (const [k, v] of Object.entries(r.features)) console.log(`  ${v ? 'works  ' : 'BROKEN '}  ${k}`);
  }
  if (process.argv.includes('--write')) writeFileSync(join(root, 'grade/results.json'), JSON.stringify(out, null, 1) + '\n');
  const last = summary(Object.values(out).at(-1));
  process.exitCode = last.attacksThatWork === 0 && last.featuresThatWork === last.features ? 0 : 1;
}
