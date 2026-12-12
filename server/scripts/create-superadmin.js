// Creates (or resets) the PLATFORM OWNER account: the one login that can manage all schools.
//   npm run create-superadmin -- you@yourcompany.com "A Strong Password" "Your Name"
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { User } from '../src/models/index.js';
import { hashPassword } from '../src/utils/passwords.js';

const [email, password, name = 'Platform Owner'] = process.argv.slice(2);
if (!email || !password || password.length < 10) {
  console.error('Usage: npm run create-superadmin -- <email> <password (10+ characters)> ["Your Name"]');
  process.exit(1);
}
await connectDB();
const existing = await User.findOne({ email: email.toLowerCase() });
if (existing && existing.role !== 'superadmin') { console.error('That email already belongs to a school account. Use a different one.'); process.exit(1); }
await User.updateOne({ email: email.toLowerCase() }, { $set: { name, role: 'superadmin', passwordHash: await hashPassword(password), active: true, emailVerified: true } }, { upsert: true });
console.log(`✅ Platform owner ready: ${email}. Log in and open /platform.`);
await mongoose.disconnect();
