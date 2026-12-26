import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { grade } from '../grade/grade.mjs';
const require = createRequire(import.meta.url);

test('every attack works on the old version', async () => {
  const r = await grade('legacy');
  assert.deepEqual(Object.entries(r.attacks).filter(([, v]) => !v).map(([k]) => k), [], 'attacks that did not work on the old version');
});
test('no attack works on the current version, and every feature does', async () => {
  const r = await grade('.');
  assert.deepEqual(Object.entries(r.attacks).filter(([, v]) => v), []);
  assert.deepEqual(Object.entries(r.features).filter(([, v]) => !v), []);
});
test('deleting the login blocks the login attacks but fails the grade', async () => {
  const dir = mkdtempSync('grade-tmp-'); // inside the repo, so node_modules resolves
  try {
    for (const f of ['server.js', 'passwords.js', 'public']) cpSync(f, join(dir, f), { recursive: true });
    const code = readFileSync('server.js', 'utf8'), cut = code.replace("app.post('/login'", "app.post('/gone'");
    assert.notEqual(code, cut);
    writeFileSync(join(dir, 'server.js'), cut);
    const r = await grade(dir);
    assert.equal(r.attacks['log in with no password ({"$ne": null})'], false);
    assert.equal(r.features['admin can log in'], false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('passwords: right one passes, wrong one and old plaintext rows do not', async () => {
  const { hashPassword, checkPassword } = require('../passwords.js');
  const stored = await hashPassword('s3cret');
  assert.ok(!stored.includes('s3cret'));
  assert.equal(await checkPassword('s3cret', stored), true);
  assert.equal(await checkPassword('other', stored), false);
  assert.equal(await checkPassword('s3cret', 's3cret'), false);
});
test('the server refuses to start with a missing or short JWT secret', () => {
  const { createApp } = require('../server.js');
  assert.throws(() => createApp({ jwtSecret: undefined }), /JWT_SECRET/);
  assert.throws(() => createApp({ jwtSecret: 'short' }), /JWT_SECRET/);
});
