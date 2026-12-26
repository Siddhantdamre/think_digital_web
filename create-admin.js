// node create-admin.js <username>   Asks MongoDB (MONGO_URI in .env) to add or reset an admin, and prints a new password.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const { User } = require('./server');
const { hashPassword } = require('./passwords');
const username = process.argv[2];
if (!username || !process.env.MONGO_URI) { console.error('Usage: node create-admin.js <username>   (needs MONGO_URI)'); process.exit(1); }
(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const password = require('node:crypto').randomBytes(12).toString('base64url');
  const user = await User.findOne({ username }) || new User({ username });
  user.password = await hashPassword(password);
  await user.save();
  console.log(`Admin "${username}" is ready. Password (shown once): ${password}`);
  await mongoose.disconnect();
})().catch(e => { console.error(e.name); process.exit(1); });
