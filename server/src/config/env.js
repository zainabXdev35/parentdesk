// Reads settings from the .env file and stops with a clear message if something is missing.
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
};
if (!['invite', 'open'].includes(env.registrationMode)) throw new Error('REGISTRATION_MODE must be "invite" or "open".');

if (env.jwtSecret.length < 16) throw new Error('JWT_SECRET must be at least 16 characters long.');
