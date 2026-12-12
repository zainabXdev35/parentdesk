import { env } from './config/env.js';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';

await connectDB();
createApp().listen(env.port, () => console.log(`🚀 ParentDesk API running on http://localhost:${env.port}  (try /api/health)`));
