// Preloaded into the server being graded. Fills the database, then lets the server start as it normally would.
const { createRequire } = require('node:module');
const path = require('node:path');
const dir = process.env.GRADE_DIR;
const need = createRequire(path.join(dir, 'server.js'));
const mongoose = need('mongoose');
const seed = JSON.parse(process.env.GRADE_SEED).map(([m, d]) => [m, { ...d, ...(d.date && { date: new Date(d.date) }) }]);
let hash = async p => p; // a server that keeps plaintext passwords is graded with a plaintext one
try { hash = need('./passwords').hashPassword; } catch { /* no passwords.js */ }

if (process.env.GRADE_MEMORY) {
  const db = require('./memory-mongo.cjs')(mongoose), connect = mongoose.connect;
  mongoose.connect = async (...a) => {
    for (const [model, doc] of seed) db.insert(model, { ...doc, ...(doc.password && { password: await hash(doc.password) }) });
    return connect(...a);
  };
} else {
  const connect = mongoose.connect.bind(mongoose);
  mongoose.connect = async (uri, opts = {}) => {
    // Old servers pass options the current driver refuses (useNewUrlParser, useUnifiedTopology were
    // removed in driver 4). They change nothing today, so drop them: the grade is about the app.
    const { useNewUrlParser, useUnifiedTopology, useCreateIndex, useFindAndModify, ...rest } = opts || {};
    const m = await connect(uri, rest);
    await m.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map(x => x.createIndexes()));
    for (const [model, doc] of seed) await mongoose.model(model).collection.insertOne({ ...doc, ...(doc.password && { password: await hash(doc.password) }) });
    return m;
  };
}
