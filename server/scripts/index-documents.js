// Makes every uploaded document searchable by the AI (or rebuilds it after you change the AI model).   Run:  npm run index
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { indexPending } from '../src/services/indexing.js';
import { Document } from '../src/models/index.js';

await connectDB();
const n = await indexPending();
const bad = await Document.countDocuments({ indexError: { $ne: '' } });
console.log(`✅ Processed ${n} document(s).${bad ? ` ⚠️ ${bad} still have an error: run "npm run ai:check" to see what is wrong with the AI connection.` : ''}`);
await mongoose.disconnect();
