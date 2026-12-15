// Outbound delivery layer for the Automation Layer:
//   - WhatsApp: Twilio WhatsApp, Meta WhatsApp Cloud API, or WAHA / custom HTTP gateway
//   - SMS:      Twilio REST API
//   - Email:    Nodemailer SMTP
// Never pretends a message was sent when credentials or recipient details are missing.
import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

function getConfig() {
  const e = process.env;
  return {
    whatsappProvider: (e.WHATSAPP_PROVIDER ?? env.whatsappProvider ?? '').toLowerCase(),
    whatsappWebhookUrl: (e.WHATSAPP_WEBHOOK_URL ?? env.whatsappWebhookUrl ?? '').trim(),
    whatsappApiToken: e.WHATSAPP_API_TOKEN ?? env.whatsappApiToken ?? '',
    whatsappPhoneNumberId: e.WHATSAPP_PHONE_NUMBER_ID ?? env.whatsappPhoneNumberId ?? '',
    whatsappSession: e.WHATSAPP_SESSION ?? env.whatsappSession ?? 'default',
    whatsappBaseUrl: (e.WHATSAPP_BASE_URL || 'https://graph.facebook.com/v20.0').replace(/\/$/, ''),
    twilioBaseUrl: (e.TWILIO_BASE_URL || 'https://api.twilio.com').replace(/\/$/, ''),
    twilioAccountSid: e.TWILIO_ACCOUNT_SID ?? env.twilioAccountSid ?? '',
    twilioAuthToken: e.TWILIO_AUTH_TOKEN ?? env.twilioAuthToken ?? '',
    twilioSmsFrom: e.TWILIO_SMS_FROM ?? env.twilioSmsFrom ?? '',
    twilioWhatsappFrom: e.TWILIO_WHATSAPP_FROM ?? env.twilioWhatsappFrom ?? '',
    smtpHost: e.SMTP_HOST ?? env.smtpHost ?? '',
    smtpPort: Number(e.SMTP_PORT || env.smtpPort || 587),
    smtpSecure: (e.SMTP_SECURE ?? String(env.smtpSecure)) === 'true',
    smtpUser: e.SMTP_USER ?? env.smtpUser ?? '',
    smtpPass: e.SMTP_PASS ?? env.smtpPass ?? '',
    smtpFrom: e.SMTP_FROM ?? env.smtpFrom ?? (e.SMTP_USER || env.smtpUser || ''),
  };
}

// Normalizes Pakistani local mobile numbers ("0300 1112223" -> "+923001112223") and strips spaces.
export function normalizePhone(raw) {
  const cleaned = String(raw || '').replace(/[\s()-]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) return cleaned;
  if (cleaned.startsWith('00')) return '+' + cleaned.slice(2);
  if (/^03\d{9}$/.test(cleaned)) return '+92' + cleaned.slice(1);
  if (/^92\d{10}$/.test(cleaned)) return '+' + cleaned;
  return cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
}

export function messagingStatus() {
  const c = getConfig();
  const twilioReady = !!(c.twilioAccountSid && c.twilioAuthToken);
  const emailConfigured = !!(c.smtpHost && c.smtpUser && c.smtpPass);
  const smsConfigured = !!(twilioReady && c.twilioSmsFrom);
  const whatsappConfigured =
    (c.whatsappProvider === 'twilio' && twilioReady && !!c.twilioWhatsappFrom) ||
    (c.whatsappProvider === 'meta' && !!c.whatsappPhoneNumberId && !!c.whatsappApiToken) ||
    (c.whatsappProvider === 'waha' && !!c.whatsappWebhookUrl);
  return {
    whatsapp: { configured: whatsappConfigured, provider: c.whatsappProvider || null },
    sms: { configured: smsConfigured, provider: smsConfigured ? 'twilio' : null },
    email: { configured: emailConfigured, provider: emailConfigured ? 'nodemailer' : null },
  };
}

async function sendViaTwilio(c, { to, from, body }) {
  const auth = Buffer.from(`${c.twilioAccountSid}:${c.twilioAuthToken}`).toString('base64');
  const form = new URLSearchParams({ To: to, From: from, Body: body });
  const res = await fetch(`${c.twilioBaseUrl}/2010-04-01/Accounts/${encodeURIComponent(c.twilioAccountSid)}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, configured: true, error: data.message || `Twilio error (${res.status})` };
  return { ok: true, configured: true, externalMessageId: data.sid || '' };
}

async function sendEmail(c, { toEmail, subject, text }) {
  if (!c.smtpHost || !c.smtpUser || !c.smtpPass) {
    return { ok: false, configured: false, channel: 'Email', error: 'Nodemailer SMTP is not configured (set SMTP_HOST, SMTP_USER, SMTP_PASS in server/.env).' };
  }
  if (!toEmail) return { ok: false, configured: true, channel: 'Email', error: 'Parent email address is missing.' };
  try {
    const transporter = nodemailer.createTransport({
      host: c.smtpHost,
      port: c.smtpPort,
      secure: c.smtpSecure,
      auth: { user: c.smtpUser, pass: c.smtpPass },
    });
    const info = await transporter.sendMail({
      from: c.smtpFrom || c.smtpUser,
      to: toEmail,
      subject: subject || 'ParentDesk Notification',
      text,
    });
    return { ok: true, configured: true, channel: 'Email', externalMessageId: info.messageId || '' };
  } catch (e) {
    return { ok: false, configured: true, channel: 'Email', error: `Nodemailer failed: ${e.message}` };
  }
}

async function sendSms(c, { toPhone, text }) {
  if (!c.twilioAccountSid || !c.twilioAuthToken || !c.twilioSmsFrom) {
    return { ok: false, configured: false, channel: 'SMS', error: 'Twilio SMS is not configured (set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_SMS_FROM in server/.env).' };
  }
  const to = normalizePhone(toPhone);
  if (!to) return { ok: false, configured: true, channel: 'SMS', error: 'Parent phone number is missing.' };
  const r = await sendViaTwilio(c, { to, from: c.twilioSmsFrom, body: text });
  return { ...r, channel: 'SMS' };
}

async function sendWhatsapp(c, { toPhone, text }) {
  const to = normalizePhone(toPhone);
  if (!c.whatsappProvider) {
    return { ok: false, configured: false, channel: 'WhatsApp', error: 'WhatsApp is not configured (set WHATSAPP_PROVIDER and credentials in server/.env).' };
  }
  if (!to) return { ok: false, configured: true, channel: 'WhatsApp', error: 'Parent phone number is missing.' };

  if (c.whatsappProvider === 'twilio') {
    if (!c.twilioAccountSid || !c.twilioAuthToken || !c.twilioWhatsappFrom) {
      return { ok: false, configured: false, channel: 'WhatsApp', error: 'Twilio WhatsApp is not configured (set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM).' };
    }
    const from = c.twilioWhatsappFrom.startsWith('whatsapp:') ? c.twilioWhatsappFrom : `whatsapp:${c.twilioWhatsappFrom}`;
    const r = await sendViaTwilio(c, { to: `whatsapp:${to}`, from, body: text });
    return { ...r, channel: 'WhatsApp' };
  }

  if (c.whatsappProvider === 'meta') {
    if (!c.whatsappPhoneNumberId || !c.whatsappApiToken) {
      return { ok: false, configured: false, channel: 'WhatsApp', error: 'Meta WhatsApp Cloud API is not configured (set WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_API_TOKEN).' };
    }
    const res = await fetch(`${c.whatsappBaseUrl}/${encodeURIComponent(c.whatsappPhoneNumberId)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${c.whatsappApiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: to.replace(/^\+/, ''), type: 'text', text: { body: text } }),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, configured: true, channel: 'WhatsApp', error: data.error?.message || `Meta WhatsApp error (${res.status})` };
    return { ok: true, configured: true, channel: 'WhatsApp', externalMessageId: data.messages?.[0]?.id || '' };
  }

  if (c.whatsappProvider === 'waha') {
    if (!c.whatsappWebhookUrl) {
      return { ok: false, configured: false, channel: 'WhatsApp', error: 'WAHA WhatsApp is not configured (set WHATSAPP_WEBHOOK_URL).' };
    }
    const headers = { 'Content-Type': 'application/json', ...(c.whatsappApiToken ? { 'X-Api-Key': c.whatsappApiToken } : {}) };
    const res = await fetch(c.whatsappWebhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ session: c.whatsappSession, chatId: `${to.replace(/^\+/, '')}@c.us`, text }),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, configured: true, channel: 'WhatsApp', error: data.error || data.message || `WAHA error (${res.status})` };
    return { ok: true, configured: true, channel: 'WhatsApp', externalMessageId: data.key?.id || data.id || '' };
  }

  return { ok: false, configured: false, channel: 'WhatsApp', error: `Unknown WHATSAPP_PROVIDER "${c.whatsappProvider}".` };
}

export async function deliverMessage({ channel = 'WhatsApp', toPhone = '', toEmail = '', subject = '', text = '' }) {
  if (!String(text || '').trim()) return { ok: false, configured: true, channel, error: 'Message body is empty.' };
  if (channel === 'Email') return sendEmail(getConfig(), { toEmail, subject, text });
  if (channel === 'SMS') return sendSms(getConfig(), { toPhone, text });
  if (channel === 'WhatsApp') return sendWhatsapp(getConfig(), { toPhone, text });
  return { ok: false, configured: false, channel, error: `Unsupported channel "${channel}".` };
}
