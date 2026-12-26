// npm run demo: the whole site with an in-memory database and sample data. Nothing is saved.
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const db = require('./grade/memory-mongo.cjs')(mongoose);
const { createApp } = require('./server');
const { hashPassword } = require('./passwords');
const day = n => new Date(Date.now() + n * 864e5);
(async () => {
  const password = crypto.randomBytes(6).toString('base64url'), port = process.env.PORT || 5000;
  db.insert('User', { username: 'demo', password: await hashPassword(password) });
  db.insert('Member', { name: 'Sample Member', role: 'President', contact: 'president@example.com' });
  db.insert('Member', { name: 'Another Member', role: 'Design lead', contact: 'design@example.com' });
  db.insert('Event', { title: 'Sample: Intro to Git', description: 'Bring a laptop.', date: day(7), attendees: ['Sample Member'] });
  db.insert('Workshop', { title: 'Sample: Web security', description: 'We attack our own site.', speaker: 'Another Member', date: day(14) });
  db.insert('Blog', { title: 'Sample post', content: 'Posts are shown as text, so <b>tags</b> and <script>alert(1)</script> do nothing.', createdAt: new Date() });
  db.insert('Resource', { downloads: [], links: [{ title: 'OWASP Top Ten', url: 'https://owasp.org/www-project-top-ten/' }] });
  createApp({ jwtSecret: crypto.randomBytes(32).toString('hex') }).listen(port, () => console.log(`Think Digital demo on http://localhost:${port}  (login: demo / ${password})`));
})();
