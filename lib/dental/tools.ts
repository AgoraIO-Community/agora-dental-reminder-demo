import { randomBytes } from 'node:crypto';
import type { LlmTool } from 'agora-agents';
import type { V3 } from 'agora-agents';
import { ATTENDANCE, CALL_OUTCOMES, CLINIC, TIME_ZONE, TRANSFER_REASONS, canTransfer, type Calendar } from './calendar';
import { getConversationContext } from '../prompt-context';

const runtime = globalThis as typeof globalThis & { dentalToolSecret?: string };
/** Service credential for tool callbacks. A fresh value per process: tools stop working after a restart, like the visits. */
export const toolSecret = runtime.dentalToolSecret ??= randomBytes(32).toString('hex');

type Spec = { name: string; description: string; properties: Record<string, Record<string, unknown>> };

/** One tool contract shared by browser (v3 ephemeral session) and phone (v3 saved agent) paths. */
export function toolSpecs(calendar: Calendar): Spec[] {
  // The agent schema survives slot changes. Availability is checked at proposal and confirmation.
  const slotIds = [...calendar.slots.keys()];
  return [
    { name: 'verifyPatientIdentity', description: 'Check the caller\'s date of birth before sharing anything about the appointment. Convert what they say to YYYY-MM-DD; confirm the year if unclear.', properties: { dateOfBirth: { type: 'string', description: 'YYYY-MM-DD' } } },
    { name: 'getAppointment', description: 'Read the verified patient\'s current appointment. Returns verification_required until identity is verified.', properties: {} },
    { name: 'recordAttendance', description: 'Record whether the verified patient plans to attend.', properties: { attendance: { type: 'string', enum: [...ATTENDANCE] } } },
    { name: 'findOpenings', description: 'Find open appointment times. Use any for no date preference.', properties: { date: { type: 'string', description: 'any, or a New York date YYYY-MM-DD' }, period: { type: 'string', enum: ['any', 'morning', 'afternoon'] } } },
    { name: 'prepareReschedule', description: 'Prepare moving the appointment to an opening returned by findOpenings. Does not change anything until respondToReview confirms.', properties: { slotId: { type: 'string', enum: slotIds, description: 'slotId from findOpenings; never say it aloud' } } },
    { name: 'prepareCancellation', description: 'Prepare cancelling the appointment. Does not change anything until respondToReview confirms.', properties: {} },
    { name: 'respondToReview', description: 'Answer the latest readBack. Use confirm for a clear yes, decline for no or keeping the current appointment, change only for an explicit request for a different option, and unclear for an ambiguous answer.', properties: { reviewId: { type: 'string' }, decision: { type: 'string', enum: ['confirm', 'decline', 'change', 'unclear'] } } },
    { name: 'transferToFrontDesk', description: 'Save a front desk summary with consent. Only transfer when the result explicitly enables it. Saving alone never notifies anyone.', properties: { reason: { type: 'string', enum: [...TRANSFER_REASONS] }, summary: { type: 'string', description: 'One or two sentences for staff: who, what they need, what was already done. No date of birth.' } } },
    { name: 'reportCallOutcome', description: 'Silently close the reminder when the caller ends the conversation. Use declined only for refusing the reminder itself. Declining an optional change or help after the reminder counts as completed.', properties: { outcome: { type: 'string', enum: [...CALL_OUTCOMES] } } },
  ];
}

const schema = (properties: Spec['properties'], extra: Spec['properties'] = {}) => ({
  type: 'object' as const, properties: { ...extra, ...properties }, required: Object.keys({ ...extra, ...properties }), additionalProperties: false,
});

/** Browser (v3 ephemeral session): the visit capability travels in a header the model never sees. */
export function browserTools(origin: string, calendar: Calendar, capability: string, secret = toolSecret): LlmTool[] {
  return toolSpecs(calendar).map(spec => ({
    type: 'function',
    function: { name: spec.name, description: spec.description, parameters: schema(spec.properties) },
    server: {
      method: 'POST', url: `${origin}/api/dental/tools/${spec.name}`, timeout_ms: 10000,
      headers: { Authorization: `Bearer ${secret}`, 'X-Dental-Visit': capability, 'Content-Type': 'application/json' },
      body: Object.fromEntries(Object.keys(spec.properties).map(key => [key, `{{args.${key}}}`])),
    },
  }));
}

/**
 * Phone (v3 saved agent): variables do not expand in tool headers, so the per-contact capability is a
 * model-visible variable the model copies into each call. It isolates fictional visits; it is not authentication.
 */
export function phoneTools(origin: string, calendar: Calendar): V3.AgentRequest_FunctionTool[] {
  const capability = { capability: { type: 'string', description: 'Copy the private capability from your instructions. Never speak it.' } };
  return toolSpecs(calendar).map(spec => ({
    type: 'function', name: spec.name, description: spec.description, parameters: schema(spec.properties, capability),
    execution: { mode: 'sync' },
    server: {
      method: 'POST', url: `${origin}/api/dental/tools/${spec.name}`, timeout_ms: 10000,
      headers: { Authorization: `Bearer ${toolSecret}`, 'Content-Type': 'application/json' },
      // The tool route reads body.capability and the tool arguments; declare them like browserTools.
      body: Object.fromEntries(Object.keys({ ...capability, ...spec.properties }).map(key => [key, `{{args.${key}}}`])),
    },
  }));
}

export function toolOrigin() {
  const value = process.env.AGENT_TOOL_SERVER_URL?.trim();
  if (!value) return undefined;
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.href !== url.origin + '/') return undefined;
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
    'Keeping the current time by voice or on screen settles the decision. For a spoken refusal use decline. Acknowledge the unchanged booking once. Never ask again or suggest alternatives unless the caller requests one.',
    'After a cancellation by voice or screen, acknowledge it once. Never offer to reschedule or look up openings for a cancelled appointment. If asked for a new time, explain that a new booking requires the front desk.',
    '7. If they request a person, verification is locked, or they ask clinical, billing or insurance questions, follow the front desk policy. Only with consent, call transferToFrontDesk with a short summary and follow its instruction.',
    canTransfer(channel)
      ? 'Front desk policy: offer a live transfer. Save the summary first and wait for the transfer instruction.'
      : 'Front desk policy: this demo can only save a summary on screen. Explain this before asking for consent. Never imply that staff received details, will call back or can join the call.',
    '8. Emergencies: if the caller describes severe pain, swelling, bleeding or trouble breathing, tell them to call 911 or seek urgent care now, and offer the front desk.',
    '9. After an appointment decision, say only the result and wait. When the caller says goodbye or declines further help, silently call reportCallOutcome with completed and give a short goodbye. Use declined only if they refuse the reminder itself.',
    '# Rules',
    'Use at most one question per turn and keep turns to one or two short sentences. Speak times as words, for example two PM. Keep all internal actions silent. Never narrate logging, reporting or tool calls. Never read IDs or capabilities aloud.',
    'Use only facts returned by tools. Do not invent openings, prices, insurance coverage or preparation instructions. Do not collect anything beyond a date of birth for verification: no insurance, payment, symptoms or medical history.',
    'If a tool returns an error or instruction, follow it. If a tool fails, apologize once and offer the front desk.',
    getConversationContext(TIME_ZONE, now),
  ].join('\n');
}
