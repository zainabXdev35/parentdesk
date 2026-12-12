// Runs the fake Chatwoot as a stand-alone server (used by the browser tests).   node scripts/mock-chatwoot-run.js [port]
import { startMockChatwoot } from './mock-chatwoot.js';
const { url } = await startMockChatwoot({ botToken: 'bot-token', port: Number(process.argv[2] || 3999) });
console.log(`Fake Chatwoot listening on ${url}`);
