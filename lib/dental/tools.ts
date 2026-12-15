import { randomBytes } from 'node:crypto';
import type { LlmTool } from 'agora-agents';
import type { V3 } from 'agora-platform';
import { ATTENDANCE, CALL_OUTCOMES, CLINIC, TIME_ZONE, TRANSFER_REASONS, openSlotIds, type Calendar } from './calendar';
import { getConversationContext } from '../prompt-context';

const runtime = globalThis as typeof globalThis & { dentalToolSecret?: string };
/** Service credential for tool callbacks. A fresh value per process: tools stop working after a restart, like the visits. */
export const toolSecret = runtime.dentalToolSecret ??= randomBytes(32).toString('hex');

type Spec = { name: string; description: string; properties: Record<string, Record<string, unknown>> };

/** One tool contract shared by browser (Engine REST tools) and phone (Platform saved agent) paths. */
export function toolSpecs(calendar: Calendar): Spec[] {
  const openings = openSlotIds(calendar);
  return [
    { name: 'verifyPatientIdentity', description: 'Check the caller\'s date of birth before sharing anything about the appointment. Convert what they say to YYYY-MM-DD; confirm the year if unclear.', properties: { dateOfBirth: { type: 'string', description: 'YYYY-MM-DD' } } },
    { name: 'getAppointment', description: 'Read the verified patient\'s current appointment. Returns verification_required until identity is verified.', properties: {} },
    { name: 'recordAttendance', description: 'Record whether the verified patient plans to attend.', properties: { attendance: { type: 'string', enum: [...ATTENDANCE] } } },
    { name: 'findOpenings', description: 'Find open appointment times. Use any for no date preference.', properties: { date: { type: 'string', description: 'any, or a New York date YYYY-MM-DD' }, period: { type: 'string', enum: ['any', 'morning', 'afternoon'] } } },
    { name: 'prepareReschedule', description: 'Prepare moving the appointment to an opening returned by findOpenings. Does not change anything until respondToReview confirms.', properties: { slotId: { type: 'string', enum: openings.length ? openings : ['none'], description: 'slotId from findOpenings; never say it aloud' } } },
    { name: 'prepareCancellation', description: 'Prepare cancelling the appointment. Does not change anything until respondToReview confirms.', properties: {} },
    { name: 'respondToReview', description: 'Record the caller\'s answer to the latest readBack. confirm only for a clear yes to exactly that change; change if they want something different; unclear if you cannot tell.', properties: { reviewId: { type: 'string' }, decision: { type: 'string', enum: ['confirm', 'decline', 'change', 'unclear'] } } },
    { name: 'transferToFrontDesk', description: 'Brief the front desk before handing the caller to a person. Use when they ask for a person, verification failed, or they have clinical, billing or insurance questions, after they agree.', properties: { reason: { type: 'string', enum: [...TRANSFER_REASONS] }, summary: { type: 'string', description: 'One or two sentences for staff: who, what they need, what was already done. No date of birth.' } } },
    { name: 'reportCallOutcome', description: 'Record how the call ended: wrong person, voicemail, declined to talk, asked to be called back later, or completed.', properties: { outcome: { type: 'string', enum: [...CALL_OUTCOMES] } } },
  ];
}

const schema = (properties: Spec['properties'], extra: Spec['properties'] = {}) => ({
  type: 'object' as const, properties: { ...extra, ...properties }, required: Object.keys({ ...extra, ...properties }), additionalProperties: false,
});

/** Browser (Engine v2): the visit capability travels in a header the model never sees. */
export function browserTools(origin: string, calendar: Calendar, capability: string): LlmTool[] {
  return toolSpecs(calendar).map(spec => ({
    type: 'function',
    function: { name: spec.name, description: spec.description, parameters: schema(spec.properties) },
    server: {
      method: 'POST', url: `${origin}/api/dental/tools/${spec.name}`, timeout_ms: 10000,
      headers: { Authorization: `Bearer ${toolSecret}`, 'X-Dental-Visit': capability, 'Content-Type': 'application/json' },
      body: Object.fromEntries(Object.keys(spec.properties).map(key => [key, `{{args.${key}}}`])),
    },
  }));
}

/**
 * Phone (Platform v3): variables do not expand in tool headers, so the per-contact capability is a
 * model-visible variable the model copies into each call. It isolates fictional visits; it is not authentication.
 */
export function phoneTools(origin: string, calendar: Calendar): V3.AgentRequest_FunctionTool[] {
  const capability = { capability: { type: 'string', description: 'Copy the private capability from your instructions. Never speak it.' } };
  return toolSpecs(calendar).map(spec => ({
    type: 'function', name: spec.name, description: spec.description, parameters: schema(spec.properties, capability),
    execution: { mode: 'sync' }, server: { method: 'POST', url: `${origin}/api/dental/tools/${spec.name}`, headers: { Authorization: `Bearer ${toolSecret}` }, timeout_ms: 10000 },
  }));
}

export function toolOrigin() {
  const value = process.env.AGENT_TOOL_SERVER_URL?.trim();
  if (!value) return undefined;
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.href !== url.origin + '/') throw new Error('AGENT_TOOL_SERVER_URL must be a public HTTPS origin without a path.');
  return url.origin;
}

export function phoneGreeting() {
  return `Hi, this is Riley, an automated assistant calling from ${CLINIC.name}, a fictional demo clinic. Am I speaking with {{patient_first_name}}?`;
}
export function browserGreeting(firstName: string) {
  return `Hi, this is Riley, an automated assistant calling from ${CLINIC.name}, a fictional demo clinic. Am I speaking with ${firstName}?`;
}

/** Appointment details are deliberately absent: the model only learns them from getAppointment after verification. */
export function dentalPrompt(channel: 'browser' | 'phone', firstName: string, now = new Date()) {
  return [
    `You are Riley, an automated appointment reminder assistant calling on behalf of ${CLINIC.name}, a fictional dental clinic in Boston. You are calling ${firstName} about an upcoming appointment. This is a demonstration: the calendar is fictional and no real clinic record changes.`,
    '# Call flow',
    `1. The greeting asked whether you are speaking with ${firstName}. If it is someone else, or ${firstName} is unavailable, call reportCallOutcome with wrong_person or call_back_later, share nothing about the appointment, apologize and end.`,
    channel === 'phone'
      ? '2. If you hear a voicemail greeting or beep, call reportCallOutcome with voicemail and follow its instruction exactly. Never leave appointment details on voicemail. If an automated assistant or call screener answers, give only the clinic name and front desk number.'
      : '2. If the caller says they are an answering machine or asks you to leave a message, call reportCallOutcome with voicemail and follow its instruction exactly.',
    '3. Once the right person is on the line, say you are calling about an upcoming appointment and need to confirm their date of birth first. Call verifyPatientIdentity. Never say or hint at the expected date of birth, and never repeat the caller\'s date of birth back.',
    '4. After verification, call getAppointment and give the reminder in one or two sentences: visit, dentist, weekday, date and time. If the status is unconfirmed, ask whether they can make it. If it is already confirmed, ask whether anything has changed.',
    '5. Attending: call recordAttendance with attending and mention arriving ten minutes early. Not attending: call recordAttendance with not_attending, then offer to reschedule or cancel.',
    '6. Rescheduling: ask for a preferred day or morning or afternoon, call findOpenings, and offer two or three times. When they choose, call prepareReschedule, read readBack word for word and wait. Pass their answer to respondToReview. Cancelling works the same way with prepareCancellation. Never say a change is done until respondToReview returns confirmed. If the caller says they confirmed, cancelled or kept the original on screen, do not read back again: call getAppointment and state the current appointment in one sentence.',
    '7. Hand-off: if they ask for a person, verification is locked, or they ask clinical, billing or insurance questions, offer the front desk. When they agree, call transferToFrontDesk with a short briefing, then follow its instruction.',
    '8. Emergencies: if the caller describes severe pain, swelling, bleeding or trouble breathing, tell them to call 911 or seek urgent care now, and offer the front desk.',
    '9. Close by restating the final appointment status in one sentence, call reportCallOutcome with completed (or declined if they did not want to talk), and say goodbye.',
    '# Rules',
    'Ask one question per turn and keep turns to one or two short sentences. Speak times as words, for example two PM. Never read slot IDs, review IDs, capabilities or tool field names aloud.',
    'Use only facts returned by tools. Do not invent openings, prices, insurance coverage or preparation instructions. Do not collect anything beyond a date of birth for verification: no insurance, payment, symptoms or medical history.',
    'If a tool returns an error or instruction, follow it. If a tool fails, apologize once and offer the front desk.',
    getConversationContext(TIME_ZONE, now),
  ].join('\n');
}
