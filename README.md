# Think Digital: I attacked my own old website

[![CI](https://github.com/Siddhantdamre/think_digital_web/actions/workflows/ci.yml/badge.svg)](https://github.com/Siddhantdamre/think_digital_web/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A college club site (Express, MongoDB, plain JavaScript) that I wrote as a beginner. I went back, wrote nine attacks against it, and rebuilt it until none of them worked.

| | attacks that work | features that work |
|---|---|---|
| my original | **9 of 9** | 6 of 10 |
| this version | **0 of 9** | 10 of 10 |

*Source: [`grade/results.json`](grade/results.json), rebuilt by `npm run grade -- --write` in a few seconds.*

## The grader

A security fix is easy to fake: delete the login page and nobody can break into it. So [`grade/grade.mjs`](grade/grade.mjs) starts a server, **attacks it and also uses it**. A version passes only if every attack fails and every feature works. One of the tests removes the login route and checks that the grader rejects the result.

It takes any folder, so it can grade a fix written by a person or by a coding agent:

```bash
npm run grade                  # my original, then the current version
npm run grade -- path/to/fix   # needs server.js and script.js (or public/script.js)
```

## Quick start

Node 22 or newer. No database needed.

```bash
npm install
npm run demo    # http://localhost:5000, prints a login; data lives in memory
npm test        # 5 tests, about 5 seconds
```

To run it for real, copy `.env.example` to `.env`, fill it in, then run `node create-admin.js <name>` and `npm start`.

## What was wrong

| attack on the original | why it worked | now |
|---|---|---|
| Log in with `{"password": {"$ne": null}}` | The request body went straight into a database query, so a query operator worked as a password | Every value must be text before it reaches the database |
| The same, with no username | as above | as above |
| Write as admin with `admin` / `password123` | The password was in `script.js`, which every visitor downloads | Accounts in the database, scrypt hashes, one-hour tokens |
| Read members' contact details | `GET /members` returned everything to anyone | Visitors see names and roles only |
| Run a script through an event title | Database text was pasted into `innerHTML` | Escaped, plus a content security policy |
| Run a script through a resource link | `javascript:` links were accepted | Only web links and same-site paths |
| Read database internals from an error | Error messages were sent to the browser | Details stay in the log |
| Read the database password from the log | The connection string was printed at startup | Not printed |
| Guess passwords | No limit | 10 wrong tries, then 15 minutes' wait |

Four of the ten features were also broken, and I had not noticed. The contact form required an admin login that the page never sent, so no visitor could ever have used it. The admin forms for events, members and blog posts failed for the same kind of reason. The original also did not start from a clean install, because `jsonwebtoken` was missing from `package.json`; the grader supplies it so the old server can be tested at all.

## Limits

- The nine attacks are ones I thought of. Passing them does not prove the site is secure.
- By default the grader uses real Mongoose with an in-memory stand-in for the database ([`grade/memory-mongo.cjs`](grade/memory-mongo.cjs)). Set `GRADE_MONGO_URI` to a throwaway database to use a real MongoDB; the CI workflow does both.
- The page checks run `script.js` against a small fake page, not a full browser.
- The login limit is kept in memory, so it covers one server process. Ten wrong tries also lock out the real owner of that account for 15 minutes.
- Tokens cannot be revoked before they expire.

## Layout

`server.js` API, `public/` pages, `passwords.js` hashing, `grade/` attacks and feature checks, `legacy/` the original server and script, kept as the target. **Do not deploy `legacy/`.**
