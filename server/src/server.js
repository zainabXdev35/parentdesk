import { env } from './config/env.js';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { indexPending } from './services/indexing.js';

await connectDB();
createApp().listen(env.port, () => {
  console.log(`🚀 ParentDesk API running on http://localhost:${env.port}  (try /api/health)`);
  console.log(`🤖 AI provider: ${env.llmProvider}${env.llmProvider === 'mock' ? '  (offline stand-in; set LLM_PROVIDER=gemini and GEMINI_API_KEY for the real thing)' : ''}`);
  console.log(`💬 Chatwoot: ${env.chatwootBaseUrl || 'not configured'}`);
  // make any not-yet-searchable documents searchable, in the background
  indexPending().then((n) => n && console.log(`📚 Indexed ${n} document(s)`)).catch((e) => console.error('Indexing at start-up failed:', e.message));
});
