// Reacts to what Chatwoot tells us. The golden rules:
//   • The bot only speaks while a conversation is PENDING (bot-controlled). Once a person takes over (OPEN), it is silent.
//   • Every incoming message is handled once, even if Chatwoot delivers it twice.
//   • Private information is shown only to a VERIFIED person.
//   • If anything goes wrong or the bot is unsure, the conversation goes to a human. It never just breaks.
import { AuditLog, Conversation, School } from '../models/index.js';
import { env } from '../config/env.js';
import { lockReason } from '../middleware/auth.js';
import { answerQuestion, HANDOFF_TEXT } from '../ai/answer.js';
import { resolveIdentity } from './chatIdentity.js';
import { learnFromConversation } from './chatLearning.js';
import { touchSchool } from './helpers.js';
import { isChatConfigured, postMessage, setStatus } from './chatwoot.js';

const PAUSED_TEXT = 'The school’s assistant is not available right now. Please contact the school office directly.';
const REASONS = { asked_for_person: 'The user asked for a person', no_knowledge: 'Nothing relevant in the school documents', quota_reached: 'The school’s monthly AI allowance is used up', ai_unavailable: 'The AI service could not be reached', ai_bad_output: 'The AI gave an unusable reply', ungrounded: 'The AI answered without citing a source', model_unsure: 'The assistant was not sure', not_in_context: 'Not in the school documents', empty_question: 'Empty message' };

const sourceLine = (sources) => {
  const docs = sources.filter((s) => s.kind === 'document').map((s) => `${s.title}${s.page ? `, page ${s.page}` : ''}`);
  const parts = [];
  if (docs.length) parts.push(`Source: ${docs.join('; ')}`);
  if (sources.some((s) => s.kind === 'record')) parts.push('From your child’s school record');
  return parts.length ? `\n\n${parts.join(' · ')}` : '';
};

export async function handleChatwootEvent(payload) {

//   console.log('CHATWOOT EVENT:', {
//   event: payload.event,
//   messageType: payload.message_type,
//   status: payload.conversation?.status,
//   content: payload.content
// });


  const accountId = String(payload?.account?.id ?? '');
  if (!accountId) return { ignored: 'no_account' };
  const school = await School.findOne({ 'chat.accountId': accountId }).lean();
  if (!school) return { ignored: 'unknown_account' };
  const convo = payload.conversation || (payload.event?.startsWith('conversation_') ? payload : {});
  const convId = Number(convo.id);

  // a person resolved / reopened the conversation in Chatwoot → keep our record in step
  if (payload.event === 'conversation_status_changed') {
    if (!Number.isFinite(convId) || convId <= 0) return { ignored: 'no_conversation' };
    const status = convo.status === 'resolved' ? 'resolved' : convo.status === 'pending' ? 'bot' : 'human';
    await Conversation.updateOne({ accountId, chatwootConversationId: convId }, { $set: { status } });
    await touchSchool(school._id);
    return { ignored: 'status_synced', status };
  }
  if (payload.event !== 'message_created') return { ignored: payload.event || 'unknown_event' };

  const incoming = payload.message_type === 'incoming' || payload.message_type === 0;
  const outgoing = payload.message_type === 'outgoing' || payload.message_type === 1;
  const text = String(payload.content || '').trim();
  const messageId = Number(payload.id);

  // Capture human staff replies in Chatwoot so Admin (Option A) or auto-learn (Option B) can feed them to the AI KB.
  if (outgoing && !payload.private && text && convId) {
    const senderType = String(payload.sender?.type || payload.sender_type || '').toLowerCase();
    if (senderType === 'user') {
      const existing = await Conversation.findOne({ accountId, chatwootConversationId: convId });
      if (existing) {
        if (messageId) {
          const claim = await Conversation.updateOne(
            { _id: existing._id, processedIds: { $ne: messageId } },
            { $push: { processedIds: { $each: [messageId], $slice: -50 } } },
          );
          if (claim.modifiedCount !== 1) return { ignored: 'duplicate' };
        }
        const replyText = text.slice(0, 1500);
        const qaItems = [...(existing.qaItems || [])];
        if (existing.lastQuestion) {
          const lastItem = qaItems[qaItems.length - 1];
          if (lastItem && !lastItem.learnedAt && lastItem.question === existing.lastQuestion) {
            lastItem.answer = replyText;
          } else {
            qaItems.push({ question: existing.lastQuestion, answer: replyText, createdAt: new Date(), learnedAt: null });
          }
        }
        const trimmedQa = qaItems.slice(-20);
        await Conversation.updateOne({ _id: existing._id }, { $set: { lastStaffReply: replyText, learnedAt: null, qaItems: trimmedQa } });
        let autoLearned = false;
        if (env.chatAutoLearn && existing.lastQuestion) {
          const updated = await Conversation.findById(existing._id).select('qaItems').lean();
          const newest = updated?.qaItems?.[updated.qaItems.length - 1];
          await learnFromConversation({ schoolId: school._id, conversationId: existing._id, itemId: newest?._id, question: existing.lastQuestion, answer: replyText })
            .then(() => { autoLearned = true; })
            .catch((e) => console.error('Auto-learn failed:', e.message));
        } else {
          await touchSchool(school._id);
        }
        return { capturedStaffReply: true, autoLearned };
      }
    }
  }

  if (!incoming || payload.private || !text || !convId) return { ignored: 'not_a_customer_message' };
  if (convo.status && convo.status !== 'pending') return { ignored: 'human_in_control' };
  if (!isChatConfigured(school)) { console.error(`Chat: account ${accountId} has no bot token / base URL configured`); return { ignored: 'not_configured' }; }

  // handle each message once (Chatwoot may redeliver)
  await Conversation.updateOne({ accountId, chatwootConversationId: convId }, { $setOnInsert: { schoolId: school._id, status: 'bot' } }, { upsert: true });
  if (messageId) {
    const claim = await Conversation.updateOne({ accountId, chatwootConversationId: convId, processedIds: { $ne: messageId } }, { $push: { processedIds: { $each: [messageId], $slice: -50 } } });
    if (claim.modifiedCount !== 1) return { ignored: 'duplicate' };
  }
  const record = await Conversation.findOne({ accountId, chatwootConversationId: convId }).lean();

  if (lockReason(school)) { await postMessage(school, convId, PAUSED_TEXT).catch((e) => console.error('Chat reply failed:', e.message)); return { replied: 'paused' }; }

  const sender = payload.sender || convo.meta?.sender || {};
  const channel = convo.channel || convo.meta?.channel || payload.inbox?.channel_type || '';
  const identity = await resolveIdentity({ schoolId: school._id, identifier: sender.identifier, phone: sender.phone_number, channel });
  const result = await answerQuestion({ school, identity, question: text, history: record?.history || [] });


  const now = new Date();
  const base = { lastQuestion: text.slice(0, 300), lastStaffReply: '', learnedAt: null, role: identity.role, userId: identity.userId || null, contactName: identity.name || sender.name || '' };

  if (!result.needsHuman) {
    try { await postMessage(school, convId, result.answer + sourceLine(result.sources)); }
    catch (e) { console.error('Chat reply failed:', e.message); return { error: 'reply_failed' }; }
    await Conversation.updateOne({ _id: record._id }, { $set: { ...base, status: 'bot', handoffReason: '' }, $inc: { botReplies: 1 }, $push: { history: { $each: [{ role: 'user', text: text.slice(0, 500), at: now }, { role: 'bot', text: result.answer.slice(0, 500), at: now }], $slice: -12 } } });
    await touchSchool(school._id);
    return { replied: true, sources: result.sources, usedRecord: result.usedRecord };
  }

  // HANDOFF: tell the user, leave the agents a private note, and switch the conversation to "open" (bot goes quiet)
  try {
    await postMessage(school, convId, HANDOFF_TEXT);
    await postMessage(school, convId, `Assistant handoff: ${REASONS[result.reason] || result.reason}.\nQuestion: ${text.slice(0, 300)}\nPerson: ${identity.verified ? `${identity.name} (${identity.role}, verified)` : 'not verified'}`, { isPrivate: true });
  

    await setStatus(school, convId, 'open');
  } catch (e) { console.error('Chat handoff failed:', e.message); return { error: 'handoff_failed' }; }
  await Conversation.updateOne({ _id: record._id }, { $set: { ...base, status: 'human', handoffReason: result.reason }, $push: { history: { $each: [{ role: 'user', text: text.slice(0, 500), at: now }], $slice: -12 } } });
  await AuditLog.create({ schoolId: school._id, userLabel: 'Assistant', action: 'Chat handed to staff', target: `${REASONS[result.reason] || result.reason} · conversation ${convId}` });
  await touchSchool(school._id);
  return { handoff: result.reason };
}
