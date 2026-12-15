// Reads settings from the .env file and stops with a clear message if something is missing.
import crypto from 'node:crypto';
import dotenv from 'dotenv';
dotenv.config({ quiet: true });

const need = (key, fallback) => {
  const value = process.env[key] ?? fallback;
  if (value === undefined || value === '') {
    throw new Error(`Missing setting "${key}". Copy .env.example to .env and fill it in.`);
  }
  return value;
};

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(need('PORT', '5000')),
  mongoUri: need('MONGODB_URI'),
  jwtSecret: need('JWT_SECRET'),
  jwtExpiresIn: need('JWT_EXPIRES_IN', '7d'),
  clientUrls: need('CLIENT_URL', 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
  timezone: need('TIMEZONE', 'Asia/Karachi'),
  authRateMax: Number(process.env.AUTH_RATE_MAX || 20), // login/register attempts per 15 min per IP
  // 'invite' = a new school needs an invite code from the platform owner (recommended for launch)
  // 'open'   = anyone can start a free trial (limits still apply)
  registrationMode: need('REGISTRATION_MODE', 'invite'),
  trialDays: Number(process.env.TRIAL_DAYS || 14),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 8),

  // ── AI (Gemini). LLM_PROVIDER=mock works fully offline: handy for development and tests.
  llmProvider: (process.env.LLM_PROVIDER || 'mock').toLowerCase(),
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiBaseUrl: (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, ''),
  llmModel: process.env.LLM_MODEL || 'auto',                         // 'auto' picks the newest Flash model your key can use
  embeddingModel: process.env.EMBEDDING_MODEL || 'gemini-embedding-001',
  embeddingDims: Number(process.env.EMBEDDING_DIMS || 768),          // 0 = the model's full size
  aiMinScore: process.env.AI_MIN_SCORE ? Number(process.env.AI_MIN_SCORE) : null, // how similar a passage must be to count as relevant
  aiTopK: Number(process.env.AI_TOP_K || 4),
  aiRetryMs: Number(process.env.AI_RETRY_MS || 1500),                // first wait after a rate-limit error (doubles each retry)
  aiReplyLanguage: (process.env.AI_REPLY_LANGUAGE || 'auto').toLowerCase(), // 'auto' or 'roman-urdu'
  chatAutoLearn: process.env.CHAT_AUTO_LEARN === 'true',               // false = Option A (Admin 1-click approve), true = Option B (auto-learn)

  // ── Chatwoot (the chat interface)
  chatwootBaseUrl: (process.env.CHATWOOT_BASE_URL || '').replace(/\/$/, ''),          // how THIS server reaches Chatwoot
  chatwootPublicUrl: (process.env.CHATWOOT_PUBLIC_URL || process.env.CHATWOOT_BASE_URL || '').replace(/\/$/, ''), // how a BROWSER reaches it
  chatwootBotToken: process.env.CHATWOOT_BOT_TOKEN || '',            // the Agent Bot's access token
  chatwootWebhookToken: process.env.CHATWOOT_WEBHOOK_TOKEN || '',    // secret in the webhook URL (?token=...)
  chatwootWebhookSecret: process.env.CHATWOOT_WEBHOOK_SECRET || '',  // the bot's signing secret (X-Chatwoot-Signature)
  chatwootAllowUnsigned: process.env.CHATWOOT_ALLOW_UNSIGNED === 'true', // only for old Chatwoot versions that don't sign
  chatTrustPhoneChannels: (process.env.CHAT_TRUST_PHONE_CHANNELS || 'whatsapp,api').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean),

  // ── Cloudinary (optional persistent file storage; required on ephemeral hosts like Railway)
  cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
  cloudinaryApiKey: process.env.CLOUDINARY_API_KEY || '',
  cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET || '',

  // ── Automation Layer (n8n + WhatsApp / Twilio SMS / Nodemailer Email)
  automationWebhookSecret: process.env.AUTOMATION_WEBHOOK_SECRET || '',
  n8nAbsenceWebhookUrl: (process.env.N8N_ABSENCE_WEBHOOK_URL || '').trim(),
  n8nFeeSendWebhookUrl: (process.env.N8N_FEE_SEND_WEBHOOK_URL || '').trim(),
  n8nTimeoutMs: Number(process.env.N8N_TIMEOUT_MS || 8000),
  whatsappProvider: (process.env.WHATSAPP_PROVIDER || '').toLowerCase(), // '', 'twilio', 'meta', or 'waha'
  whatsappWebhookUrl: (process.env.WHATSAPP_WEBHOOK_URL || '').trim(),
  whatsappApiToken: process.env.WHATSAPP_API_TOKEN || '',
  whatsappPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
  whatsappSession: process.env.WHATSAPP_SESSION || 'default',
  twilioAccountSid: process.env.TWILIO_ACCOUNT_SID || '',
  twilioAuthToken: process.env.TWILIO_AUTH_TOKEN || '',
  twilioSmsFrom: process.env.TWILIO_SMS_FROM || '',
  twilioWhatsappFrom: process.env.TWILIO_WHATSAPP_FROM || '',
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  smtpFrom: process.env.SMTP_FROM || process.env.SMTP_USER || '',
};
// Signs the "who is this user" identifier given to the chat widget (a second lock on top of Chatwoot's own).
env.chatSecret = process.env.CHAT_IDENTITY_SECRET || crypto.createHmac('sha256', env.jwtSecret).update('parentdesk-chat-identity').digest('hex');
if (!['mock', 'gemini'].includes(env.llmProvider)) throw new Error('LLM_PROVIDER must be "mock" or "gemini".');
if (env.llmProvider === 'gemini' && !env.geminiApiKey) throw new Error('LLM_PROVIDER=gemini needs GEMINI_API_KEY (get a free key at aistudio.google.com).');
if (!['invite', 'open'].includes(env.registrationMode)) throw new Error('REGISTRATION_MODE must be "invite" or "open".');

if (env.jwtSecret.length < 16) throw new Error('JWT_SECRET must be at least 16 characters long.');
