// Think Digital: club website and API.
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { hashPassword, checkPassword } = require('./passwords');

const text = { type: String, required: true };
const model = (name, fields) => mongoose.models[name] || mongoose.model(name, new mongoose.Schema(fields));
const Member = model('Member', { name: text, contact: text, role: text });
const Event = model('Event', { title: text, description: text, date: { type: Date, required: true }, attendees: [String] });
const Workshop = model('Workshop', { title: text, description: text, speaker: text, date: { type: Date, required: true } });
const Blog = model('Blog', { title: text, content: text, createdAt: { type: Date, default: Date.now } });
const Resource = model('Resource', { downloads: [{ title: String, link: String, filename: String }], links: [{ title: String, url: String }] });
const Contact = model('Contact', { name: text, email: text, subject: text, message: text, date: { type: Date, default: Date.now } });
const User = model('User', { username: { type: String, unique: true }, password: String });
const Newsletter = model('Newsletter', { email: { type: String, required: true, unique: true }, subscribedAt: { type: Date, default: Date.now } });

class BadInput extends Error {}

// Every value from a request goes through one of these. A login body such as
// {"password": {"$ne": null}} is an object, so it stops here and never becomes a database query.
const read = {
  text(body, key, max = 5000) {
    const v = body?.[key];
    if (typeof v !== 'string' || !v.trim()) throw new BadInput(`${key} is required and must be text.`);
    if (v.length > max) throw new BadInput(`${key} is too long (limit ${max}).`);
    return v.trim();
  },
  email(body, key) {
    const v = read.text(body, key, 254);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new BadInput(`${key} must be an email address.`);
    return v.toLowerCase();
  },
  date(body, key) {
    const d = new Date(read.text(body, key, 40));
    if (Number.isNaN(+d)) throw new BadInput(`${key} must be a date.`);
    return d;
  },
  url(body, key) {
    const v = read.text(body, key, 2000);
    if (!/^(https?:\/\/|\/(?!\/))/i.test(v)) throw new BadInput(`${key} must start with http://, https:// or /.`);
    return v;
  },
  list(body, key, max = 200) {
    const v = body?.[key] ?? [];
    if (!Array.isArray(v) || v.length > max) throw new BadInput(`${key} must be a list of at most ${max}.`);
    return v;
  },
};

// Ten wrong passwords per address, or per account, in 15 minutes. Kept in memory: one server process only.
function failureLimit(max = 10, windowMs = 15 * 60_000) {
  const seen = new Map();
  const live = key => (seen.get(key) || []).filter(t => Date.now() - t < windowMs);
  return {
    blocked: key => live(key).length >= max,
    fail(key) { if (seen.size > 10_000) seen.clear(); seen.set(key, [...live(key), Date.now()]); },
  };
}

function createApp({ jwtSecret }) {
  if (typeof jwtSecret !== 'string' || jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters. See .env.example.');
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-src https://www.google.com; frame-ancestors 'none'" });
    next();
  });
  app.use(express.json({ limit: '100kb' }));

  const tokenOf = req => {
    const [kind, token] = (req.headers.authorization || '').split(' ');
    if (kind !== 'Bearer' || !token) return null;
    try { return jwt.verify(token, jwtSecret, { algorithms: ['HS256'] }); } catch { return null; }
  };
  const admin = (req, res, next) => (tokenOf(req) ? next() : res.status(401).json({ message: 'Please log in.' }));
  const run = handler => (req, res, next) => handler(req, res).catch(next);

  const limit = failureLimit();
  const decoy = hashPassword(crypto.randomUUID()); // so an unknown name takes as long as a wrong password
  app.post('/login', run(async (req, res) => {
    const username = read.text(req.body, 'username', 100), password = read.text(req.body, 'password', 200);
    const keys = [`ip:${req.ip}`, `user:${username}`];
    if (keys.some(limit.blocked)) return res.status(429).json({ message: 'Too many attempts. Try again in 15 minutes.' });
    const user = await User.findOne({ username });
    const ok = await checkPassword(password, user ? user.password : await decoy);
    if (!user || !ok) { keys.forEach(limit.fail); return res.status(401).json({ message: 'Invalid credentials.' }); }
    res.json({ message: 'Login successful.', token: jwt.sign({ id: String(user._id), username }, jwtSecret, { expiresIn: '1h' }) });
  }));

  // Visitors see names and roles. Contact details need a login.
  app.get('/members', run(async (req, res) => {
    const full = Boolean(tokenOf(req));
    res.json((await Member.find()).map(m => ({ _id: m._id, name: m.name, role: m.role, ...(full && { contact: m.contact }) })));
  }));
  app.post('/members', admin, run(async (req, res) => {
    const member = await new Member({ name: read.text(req.body, 'name', 200), contact: read.text(req.body, 'contact', 200), role: read.text(req.body, 'role', 200) }).save();
    res.status(201).json({ message: 'Member added successfully', member });
  }));

  app.get('/events', run(async (req, res) => res.json(await Event.find().sort({ date: 1 }))));
  app.post('/events', admin, run(async (req, res) => {
    const attendees = read.list(req.body, 'attendees').map((_, i, all) => read.text(all, i, 200));
    const event = await new Event({ title: read.text(req.body, 'title', 200), description: read.text(req.body, 'description'), date: read.date(req.body, 'date'), attendees }).save();
    res.status(201).json({ message: 'Event added successfully', event });
  }));

  app.get('/workshops', run(async (req, res) => res.json(await Workshop.find().sort({ date: 1 }))));
  app.post('/workshops', admin, run(async (req, res) => {
    const workshop = await new Workshop({ title: read.text(req.body, 'title', 200), description: read.text(req.body, 'description'), speaker: read.text(req.body, 'speaker', 200), date: read.date(req.body, 'date') }).save();
    res.status(201).json({ message: 'Workshop added successfully', workshop });
  }));

  app.get('/blogs', run(async (req, res) => res.json(await Blog.find().sort({ createdAt: -1 }))));
  app.post('/blogs', admin, run(async (req, res) => {
    const blog = await new Blog({ title: read.text(req.body, 'title', 200), content: read.text(req.body, 'content', 50_000) }).save();
    res.status(201).json({ message: 'Blog post added successfully', blog });
  }));

  app.get('/resources', run(async (req, res) => res.json(await Resource.findOne() || { downloads: [], links: [] })));
  app.post('/resources', admin, run(async (req, res) => {
    const resource = await Resource.findOne() || new Resource();
    if (req.body?.downloads !== undefined) resource.downloads = read.list(req.body, 'downloads').map(d => ({ title: read.text(d, 'title', 200), link: read.url(d, 'link'), filename: read.text(d, 'filename', 200) }));
    if (req.body?.links !== undefined) resource.links = read.list(req.body, 'links').map(l => ({ title: read.text(l, 'title', 200), url: read.url(l, 'url') }));
    await resource.save();
    res.json({ message: 'Resources updated successfully', resource });
  }));

  app.post('/contact', run(async (req, res) => { // open to visitors: that is what a contact form is for
    await new Contact({ name: read.text(req.body, 'name', 200), email: read.email(req.body, 'email'), subject: read.text(req.body, 'subject', 200), message: read.text(req.body, 'message') }).save();
    res.status(201).json({ message: 'Your message has been sent successfully.' });
  }));

  app.post('/subscribe', run(async (req, res) => {
    try { await new Newsletter({ email: read.email(req.body, 'email') }).save(); } catch (e) {
      if (e.code === 11000) return res.status(400).json({ message: 'Email is already subscribed.' });
      throw e;
    }
    res.status(201).json({ message: 'Subscribed successfully!' });
  }));

  app.get('/latest-updates', run(async (req, res) => {
    const [events, blogs] = await Promise.all([Event.find().sort({ date: 1 }).limit(5), Blog.find().sort({ createdAt: -1 }).limit(5)]);
    res.json([...events.map(e => ({ title: e.title, description: e.description })), ...blogs.map(b => ({ title: b.title, description: b.content.slice(0, 100) + (b.content.length > 100 ? '...' : '') }))]);
  }));

  app.use(express.static(path.join(__dirname, 'public')));
  app.use((req, res) => res.status(404).json({ message: 'Route not found' }));
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err instanceof BadInput) return res.status(400).json({ message: err.message });
    if (err.type) return res.status(err.status || 400).json({ message: 'The request body could not be read.' });
    console.error(err); // details stay in the log
    res.status(500).json({ message: 'Something went wrong.' });
  });
  return app;
}

module.exports = { createApp, User };

if (require.main === module) {
  require('dotenv').config({ quiet: true });
  const { MONGO_URI, JWT_SECRET, PORT = 5000 } = process.env;
  if (!MONGO_URI) { console.error('MONGO_URI is not set. See .env.example, or run "npm run demo".'); process.exit(1); }
  const app = createApp({ jwtSecret: JWT_SECRET });
  mongoose.connect(MONGO_URI).then(() => app.listen(PORT, () => console.log(`Think Digital on http://localhost:${PORT}`)))
    .catch(e => { console.error('Could not connect to MongoDB:', e.name); process.exit(1); });
}
