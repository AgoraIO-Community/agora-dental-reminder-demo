import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { getDemoDates } from '../prompt-context';
import { DentalError, maskPhone, publish, sessionById } from './state';

/**
 * Ephemeral fictional clinic calendar. Each browser conversation or phone campaign gets a
 * freshly generated week-and-a-half of openings and one randomly chosen existing booking per
 * patient. Long-lived servers keep these in memory. Hosted browser calls use short-lived shared storage.
 */
export const TIME_ZONE = 'America/New_York';
export const CLINIC = {
  name: 'Agora Harbor Dental',
  address: '100 Example Harbor Lane, Boston, MA 02110',
  frontDesk: '(617) 555-0142',
} as const;
const HOURS = [9, 10, 11, 13, 14, 15, 16];
const BUSINESS_DAYS = 10;
// Fixed-date U.S. holidays the fictional clinic is closed (MM-DD).
const CLOSED = new Set(['01-01', '06-19', '07-04', '11-11', '12-24', '12-25', '12-31']);
const OPEN_RATE = 0.3;
const MAX_VERIFY_ATTEMPTS = 2;
const VISIT_MS = 2 * 60 * 60 * 1000;

const PATIENTS = [
  { first: 'Jordan', last: 'Ellis', dateOfBirth: '1988-03-14' },
  { first: 'Taylor', last: 'Brooks', dateOfBirth: '1992-07-02' },
  { first: 'Morgan', last: 'Reyes', dateOfBirth: '1979-11-23' },
  { first: 'Casey', last: 'Turner', dateOfBirth: '1995-01-30' },
  { first: 'Sam', last: 'Whitfield', dateOfBirth: '1984-09-08' },
  { first: 'Alex', last: 'Moreno', dateOfBirth: '1990-05-19' },
] as const;
const DENTISTS = ['Dr. Lena Ortiz', 'Dr. Marcus Hale', 'Dr. Dana Whitaker'] as const;
export const VISIT_TYPES = {
  cleaning: 'Cleaning and exam',
  checkup: 'Routine checkup',
  filling_follow_up: 'Filling follow-up',
  whitening_consult: 'Whitening consultation',
} as const;
export const TRANSFER_REASONS = ['caller_request', 'identity_not_verified', 'clinical_question', 'billing_or_insurance', 'other'] as const;
export const CALL_OUTCOMES = ['completed', 'wrong_person', 'voicemail', 'declined', 'call_back_later'] as const;
export const ATTENDANCE = ['attending', 'not_attending', 'undecided'] as const;

export type SlotId = string;
export type Calendar = { id: string; days: string[]; slots: Map<SlotId, { startsAt: string; endsAt: string; holder: 'open' | 'other' | string }> };
type Review = { id: string; kind: 'reschedule' | 'cancel'; slotId?: SlotId; readBack: string };
export type VisitEvent = { at: number; tool: string; detail: string };
export type Visit = {
  id: string;
  capability: string;
  channel: 'browser' | 'phone';
  owner: string;
  phone?: string;
  calendar: Calendar;
  expires: number;
  revision: number;
  patient: (typeof PATIENTS)[number];
  appointment: { slotId: SlotId; originalSlotId: SlotId; visitType: keyof typeof VISIT_TYPES; dentist: string; status: 'unconfirmed' | 'confirmed' | 'rescheduled' | 'cancelled' };
  identity: { verified: boolean; attempts: number; locked: boolean };
  attendance: 'unknown' | (typeof ATTENDANCE)[number];
  offered: SlotId[];
  bookingIntent?: 'clarify' | 'additional' | 'replace' | 'authorized';
  review?: Review;
  lastDecision?: { reviewId: string; result: string };
  handoff?: { reason: string; summary: string; at: number };
  outcome?: (typeof CALL_OUTCOMES)[number] | 'ended';
  events: VisitEvent[];
};

const root = globalThis as typeof globalThis & { dentalVisits?: Map<string, Visit> };
const visits: Map<string, Visit> = root.dentalVisits ??= new Map();

function offsetFor(date: string) {
  return new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, timeZoneName: 'longOffset' })
    .formatToParts(new Date(date + 'T12:00:00Z')).find(part => part.type === 'timeZoneName')!.value.replace('GMT', '') || '+00:00';
}
const pick = <T,>(items: readonly T[]) => items[randomInt(items.length)];

export function createCalendar(now = new Date()): Calendar {
  const days = getDemoDates(TIME_ZONE, now).slice(1)
    .filter(date => ![0, 6].includes(new Date(date + 'T12:00:00Z').getUTCDay()) && !CLOSED.has(date.slice(5))).slice(0, BUSINESS_DAYS);
  const slots: Calendar['slots'] = new Map();
  for (const date of days) {
    const offset = offsetFor(date);
    for (const hour of HOURS) {
      const hh = String(hour).padStart(2, '0');
      const startsAt = `${date}T${hh}:00:00${offset}`;
      const endsAt = new Date(Date.parse(startsAt) + 60 * 60_000).toISOString();
      slots.set(`${date}T${hh}`, { startsAt, endsAt, holder: Math.random() < OPEN_RATE ? 'open' : 'other' });
    }
  }
  // Every day keeps at least two openings so rescheduling always has real choices.
  for (const date of days) {
    const daily = [...slots.entries()].filter(([id]) => id.startsWith(date));
    for (const [, slot] of daily.filter(([, s]) => s.holder !== 'open').slice(0, Math.max(0, 2 - daily.filter(([, s]) => s.holder === 'open').length))) slot.holder = 'open';
  }
  return { id: randomUUID(), days, slots };
}

export function openSlotIds(calendar: Calendar) {
  return [...calendar.slots.entries()].filter(([, slot]) => slot.holder === 'open').map(([id]) => id);
}

function sweep() {
  const now = Date.now();
  for (const [key, visit] of visits) if (visit.expires < now) visits.delete(key);
  if (visits.size >= 5000) throw new DentalError('Demo appointment capacity reached. Try again later.', 503);
}

/** Choose a random patient and one of the calendar's already booked slots in the next three business days. */
export function createVisit(calendar: Calendar, owner: string, channel: Visit['channel'], phone?: string): Visit {
  sweep();
  const visit = buildVisit(calendar, owner, channel, phone);
  visits.set(visit.capability, visit);
  return visit;
}

// Shared sessions must never register a second, process-local copy.
export function buildVisit(calendar: Calendar, owner: string, channel: Visit['channel'], phone?: string): Visit {
  const soon = [...calendar.slots.entries()].filter(([id, slot]) => slot.holder === 'other' && calendar.days.slice(0, 3).some(day => id.startsWith(day)));
  if (!soon.length) throw new DentalError('The demo calendar has no booked appointment to remind.', 503);
  const [slotId, slot] = pick(soon);
  const visit: Visit = {
    id: randomUUID(), capability: randomBytes(32).toString('hex'), channel, owner, phone, calendar,
    expires: Date.now() + VISIT_MS, revision: 1, patient: pick(PATIENTS),
    appointment: { slotId, originalSlotId: slotId, visitType: pick(Object.keys(VISIT_TYPES) as (keyof typeof VISIT_TYPES)[]), dentist: pick(DENTISTS), status: Math.random() < 0.65 ? 'unconfirmed' : 'confirmed' },
    identity: { verified: false, attempts: 0, locked: false }, attendance: 'unknown', offered: [], events: [],
  };
  slot.holder = visit.id;
  return visit;
}

export function visitByCapability(capability: unknown) {
  const visit = typeof capability === 'string' ? visits.get(capability) : undefined;
  if (!visit || visit.expires < Date.now()) throw new DentalError('Demo appointment grant expired.', 401);
  return visit;
}
export function visitsOwnedBy(owner: string) { return [...visits.values()].filter(visit => visit.owner === owner && visit.expires >= Date.now()); }
export function ownedVisit(owner: string, id: string) {
  const visit = visitsOwnedBy(owner).find(item => item.id === id);
  if (!visit) throw new DentalError('Appointment not found.', 404);
  return visit;
}

export function spokenSlot(calendar: Calendar, slotId: SlotId) {
  const slot = calendar.slots.get(slotId);
  if (!slot) return 'an unknown time';
  return new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(slot.startsAt));
}

function changed(visit: Visit, tool: string, detail: string) {
  visit.revision++;
  visit.events.push({ at: Date.now(), tool, detail });
  if (visit.events.length > 40) visit.events.shift();
  const session = sessionById(visit.owner);
  if (session) publish(session);
}

export function canTransfer(channel: Visit['channel']) {
  return channel === 'phone' && Boolean(process.env.DENTAL_FRONT_DESK_NUMBER?.trim());
}

function requireVerified(visit: Visit) {
  if (visit.identity.locked) return {
    status: 'verification_locked',
    instruction: 'Identity could not be verified. Share no appointment details. ' + (canTransfer(visit.channel)
      ? 'Offer a front desk transfer.'
      : 'Offer to save a demo summary on screen. No live transfer or staff notification is available.'),
  };
  if (!visit.identity.verified) return { status: 'verification_required', instruction: `Ask ${visit.patient.first} for their date of birth and call verifyPatientIdentity before sharing anything about the appointment.` };
  return null;
}

function appointmentView(visit: Visit) {
  const { appointment } = visit;
  return {
    status: appointment.status,
    visit: VISIT_TYPES[appointment.visitType],
    dentist: appointment.dentist,
    when: appointment.status === 'cancelled' ? undefined : spokenSlot(visit.calendar, appointment.slotId) + ' Eastern',
    durationMinutes: 60,
    clinic: CLINIC.name,
    address: CLINIC.address + ' (fictional)',
    preparation: 'Arrive ten minutes early. The treating clinic gives any procedure-specific instructions.',
  };
}

function isDate(value: unknown): value is string { return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value); }

const cancellationInstruction = 'Confirm the cancellation in the demo calendar. Never offer to move a cancelled visit. Only if asked for another time, explain that a new booking requires the front desk.';

function clearChoice(visit: Visit) {
  visit.bookingIntent = undefined;
  visit.review = undefined;
  visit.offered = [];
}

function bookingGuidance(visit: Visit) {
  if (visit.bookingIntent === 'additional') return {
    status: 'additional_unsupported', frontDesk: CLINIC.frontDesk,
    instruction: 'Keep the original appointment. This demo cannot add a separate visit. Ask the caller to contact the front desk. Do not look for openings or prepare a change.',
  };
  if (visit.bookingIntent === 'replace') return {
    status: 'replacement_choice_required',
    instruction: visit.channel === 'browser'
      ? 'Ask the caller to select Move this visit on the appointment desk before looking for openings.'
      : 'A move needs approval on the demo appointment desk. If that is unavailable, refer the caller to the front desk.',
  };
  return {
    status: 'clarification_required',
    instruction: 'Ask whether they want to keep this appointment and add a separate visit, or move this appointment instead. A generic yes does not select either option.',
  };
}

// Model-provided wording can withdraw an old review or request clarification, never grant a move.
function clarifyBooking(visit: Visit, request: unknown) {
  const text = typeof request === 'string' ? request.slice(0, 240).toLowerCase() : '';
  const extra = /\b(second|additional|extra|separate|another|new|one more)\b/.test(text);
  const keep = /\b(keep|both|also|too|as well|in addition|don['’]t (?:move|change|reschedule))\b/.test(text);
  const move = /\b(reschedule|move|replace|change)\b/.test(text);
  clearChoice(visit);
  const separate = /\b(second|additional|extra|separate|one more|add|new (?:appointment|visit|booking))\b/.test(text);
  if ((extra && keep) || (separate && !move)) {
    visit.bookingIntent = 'additional';
    changed(visit, 'clarifyBooking', 'Separate bookings require the front desk');
  } else if (move && !keep && !/\b(not|don['’]t|never)\b/.test(text)) {
    visit.bookingIntent = 'replace';
    changed(visit, 'clarifyBooking', 'Waiting for permission to move this visit');
  } else {
    visit.bookingIntent = 'clarify';
    changed(visit, 'clarifyBooking', 'Asked whether to keep or move this visit');
  }
  return bookingGuidance(visit);
}

export function chooseBookingFromScreen(visit: Visit, revision: unknown, choice: unknown) {
  if (visit.outcome || requireVerified(visit) || visit.appointment.status === 'cancelled' ||
      revision !== visit.revision || !visit.bookingIntent || visit.review)
    throw new DentalError('Check the current appointment before choosing a change.', 409);
  if (choice === 'keep') {
    clearChoice(visit);
    changed(visit, 'screenKeep', 'Kept the current appointment');
    return { status: 'kept_original' };
  }
  if (visit.bookingIntent !== 'clarify' && visit.bookingIntent !== 'replace')
    throw new DentalError('Ask about moving the current appointment first.', 409);
  if (choice === 'additional') {
    visit.bookingIntent = 'additional';
    changed(visit, 'screenAdditional', 'Separate bookings require the front desk');
    return bookingGuidance(visit);
  }
  if (choice !== 'replace') throw new DentalError('Choose whether to move this visit or keep it.');
  visit.bookingIntent = 'authorized';
  changed(visit, 'screenReplace', 'Allowed a replacement proposal for the current visit');
  return { status: 'replacement_authorized' };
}

function decide(visit: Visit, reviewId: unknown, decision: unknown, source: 'voice' | 'screen') {
  if (!visit.review || visit.review.id !== reviewId) {
    const last = visit.lastDecision;
    if (last && last.reviewId === reviewId) return {
      status: 'already_decided', result: last.result, appointment: appointmentView(visit),
      instruction: visit.appointment.status === 'cancelled' ? cancellationInstruction : 'This choice was already handled. State the current appointment once without asking again.',
    };
    throw new DentalError('There is no pending change with that review ID. Prepare the change again.', 409);
  }
  const review = visit.review;
  if (review.kind === 'reschedule' && (decision === 'confirm' || decision === 'unclear')) {
    if (visit.bookingIntent !== 'authorized' || !review.slotId || !visit.offered.includes(review.slotId))
      throw new DentalError('Choose whether to move the current appointment again.', 409);
    if (source !== 'screen') return {
      status: 'screen_confirmation_required',
      instruction: 'The appointment is unchanged. Only Confirm new time on the appointment desk can approve this move. For a correction, clarify the booking again.',
    };
  }
  if (decision === 'unclear') return { status: 'still_pending', readBack: review.readBack, instruction: 'Ask the caller once more for a clear yes or no.' };
  if (decision === 'decline' || decision === 'change') {
    clearChoice(visit);
    visit.lastDecision = { reviewId: review.id, result: decision };
    changed(visit, 'respondToReview', `Caller ${decision === 'decline' ? 'declined' : 'wanted a different change than'}: ${review.readBack}`);
    return {
      status: decision === 'decline' ? 'kept_original' : 'needs_new_choice',
      appointment: appointmentView(visit),
      instruction: decision === 'decline'
        ? 'State once that the appointment stays as scheduled, without asking another question.'
        : 'The appointment is unchanged. Follow the new request only if the caller asked for a different option. Otherwise acknowledge the unchanged time and stop.',
    };
  }
  if (decision !== 'confirm') throw new DentalError('Decision must be confirm, decline, change or unclear.');
  const calendar = visit.calendar;
  const current = calendar.slots.get(visit.appointment.slotId);
  if (current?.holder !== visit.id) throw new DentalError('The appointment no longer holds this time. Check its current status.', 409);
  if (review.kind === 'reschedule') {
    const target = calendar.slots.get(review.slotId!);
    if (!target || target.holder !== 'open') {
      clearChoice(visit);
      changed(visit, 'respondToReview', `${spokenSlot(calendar, review.slotId!)} was taken before confirmation`);
      return { status: 'slot_taken', instruction: 'That opening was just taken. Ask whether to start a fresh move request.' };
    }
    current.holder = 'open';
    target.holder = visit.id;
    visit.appointment.slotId = review.slotId!;
    visit.appointment.status = 'rescheduled';
    visit.attendance = 'attending';
  } else {
    current.holder = 'open';
    visit.appointment.status = 'cancelled';
    visit.attendance = 'not_attending';
  }
  clearChoice(visit);
  visit.lastDecision = { reviewId: review.id, result: 'confirmed' };
  changed(visit, source === 'screen' ? 'screenConfirm' : 'respondToReview', review.kind === 'reschedule' ? `Moved to ${spokenSlot(calendar, visit.appointment.slotId)}` : 'Appointment cancelled');
  return { status: 'confirmed', appointment: appointmentView(visit), instruction: review.kind === 'cancel' ? cancellationInstruction : 'Tell the caller the change is saved in this demo calendar. No real clinic record changed.' };
}

export function confirmFromScreen(visit: Visit, reviewId: unknown, decision: unknown) {
  if (visit.outcome || requireVerified(visit)) throw new DentalError('This reminder is no longer available.', 409);
  return decide(visit, reviewId, decision, 'screen');
}

function finishVisit(visit: Visit, outcome: NonNullable<Visit['outcome']>, source: string) {
  visit.outcome = outcome;
  clearChoice(visit);
  changed(visit, source, `Outcome: ${outcome.replace(/_/g, ' ')}`);
}

// A terminal phone event can arrive even when the model never reported an outcome.
export function endPhoneVisit(capability: string, voicemail: boolean) {
  const visit = visits.get(capability);
  if (visit?.channel === 'phone' && !visit.outcome && visit.expires >= Date.now()) {
    finishVisit(visit, voicemail ? 'voicemail' : 'ended', 'phoneEnded');
  }
}

export function executeTool(name: string, visit: Visit, body: Record<string, unknown>): Record<string, unknown> {
  if (visit.outcome) return { status: 'not_available', instruction: 'The reminder has ended. Do not share any details or take further action.' };
  const calendar = visit.calendar;
  switch (name) {
    case 'verifyPatientIdentity': {
      if (visit.identity.verified) return { status: 'verified' };
      if (visit.identity.locked) return requireVerified(visit)!;
      if (!isDate(body.dateOfBirth)) throw new DentalError('dateOfBirth must be YYYY-MM-DD. Confirm the date with the caller.');
      visit.identity.attempts++;
      if (body.dateOfBirth === visit.patient.dateOfBirth) {
        visit.identity.verified = true;
        changed(visit, name, 'Date of birth matched');
        return { status: 'verified', instruction: 'Call getAppointment, then give the reminder.' };
      }
      visit.identity.locked = visit.identity.attempts >= MAX_VERIFY_ATTEMPTS;
      changed(visit, name, visit.identity.locked ? 'Date of birth did not match twice; details locked' : 'Date of birth did not match');
      return visit.identity.locked
        ? requireVerified(visit)!
        : { status: 'not_matched', attemptsRemaining: MAX_VERIFY_ATTEMPTS - visit.identity.attempts, instruction: 'Say it did not match and ask them to repeat their date of birth once. Never read the expected date.' };
    }
    case 'getAppointment': {
      const blocked = requireVerified(visit);
      if (blocked) return blocked;
      return {
        status: 'ok', patientFirstName: visit.patient.first, appointment: appointmentView(visit),
        attendance: visit.attendance, bookingIntent: visit.bookingIntent, pendingChange: visit.review?.readBack,
        instruction: visit.appointment.status === 'cancelled' ? cancellationInstruction : undefined,
      };
    }
    case 'recordAttendance': {
      const blocked = requireVerified(visit);
      if (blocked) return blocked;
      if (!ATTENDANCE.includes(body.attendance as never)) throw new DentalError('attendance must be attending, not_attending or undecided.');
      if (visit.appointment.status === 'cancelled') return { status: 'cancelled', instruction: 'The appointment is cancelled. Offer the front desk for a new booking.' };
      clearChoice(visit);
      visit.attendance = body.attendance as Visit['attendance'];
      if (visit.attendance === 'attending' && visit.appointment.status === 'unconfirmed') visit.appointment.status = 'confirmed';
      changed(visit, name, `Attendance: ${visit.attendance.replace('_', ' ')}`);
      return { status: 'recorded', appointment: appointmentView(visit), instruction: visit.attendance === 'not_attending' ? 'Offer to reschedule or cancel.' : 'Acknowledge briefly.' };
    }
    case 'clarifyBooking':
    case 'prepareReschedule':
    case 'findOpenings': {
      const blocked = requireVerified(visit);
      if (blocked) return blocked;
      if (visit.appointment.status === 'cancelled') return { status: 'already_cancelled', instruction: cancellationInstruction };
      if (name === 'clarifyBooking' || !visit.bookingIntent) return clarifyBooking(visit, body.request);
      if (visit.bookingIntent !== 'authorized') return bookingGuidance(visit);
      if (name === 'prepareReschedule') {
        const slotId = String(body.slotId ?? '');
        const open = calendar.slots.get(slotId)?.holder === 'open';
        if (!open || !visit.offered.includes(slotId)) {
          // Even a failed correction supersedes a previous proposal.
          if (visit.review) {
            clearChoice(visit);
            changed(visit, name, 'Discarded the previous proposal after a different time was requested');
          }
          return {
            status: open ? 'slot_not_offered' : 'slot_unavailable',
            instruction: visit.bookingIntent ? 'Choose an available time from findOpenings.' : 'The previous proposal is closed. Clarify the move again.',
          };
        }
        const readBack = `Move your ${VISIT_TYPES[visit.appointment.visitType].toLowerCase()} with ${visit.appointment.dentist} from ${spokenSlot(calendar, visit.appointment.slotId)} to ${spokenSlot(calendar, slotId)} Eastern? Confirm the new time on the appointment desk.`;
        visit.review = { id: randomUUID(), kind: 'reschedule', slotId, readBack };
        changed(visit, name, `Proposed ${spokenSlot(calendar, slotId)}`);
        return { status: 'confirmation_required', reviewId: visit.review.id, readBack, instruction: 'Read readBack, then wait for screen confirmation. Never treat a spoken yes as approval.' };
      }
      const date = body.date === 'any' || body.date === undefined ? undefined : body.date;
      if (date !== undefined && !isDate(date)) throw new DentalError('date must be any or YYYY-MM-DD.');
      const period = body.period === 'morning' || body.period === 'afternoon' ? body.period : 'any';
      const matches = openSlotIds(calendar).filter(id => (!date || id.startsWith(date as string)) && (period === 'any' || (period === 'morning' ? Number(id.slice(11)) < 12 : Number(id.slice(11)) >= 12)));
      visit.review = undefined;
      visit.offered = matches.slice(0, 4);
      changed(visit, name, visit.offered.length ? `Offered ${visit.offered.length} opening${visit.offered.length > 1 ? 's' : ''}` : 'No openings matched');
      return visit.offered.length
        ? { status: 'ok', openings: visit.offered.map(slotId => ({ slotId, spoken: spokenSlot(calendar, slotId) })), instruction: 'Offer at most two or three of these. Never say the slot ID.' }
        : { status: 'none', firstAvailableDates: [...new Set(openSlotIds(calendar).map(id => id.slice(0, 10)))].slice(0, 3), instruction: 'Say nothing matched and suggest one of these dates.' };
    }
    case 'prepareCancellation': {
      const blocked = requireVerified(visit);
      if (blocked) return blocked;
      if (visit.appointment.status === 'cancelled') return { status: 'already_cancelled', instruction: cancellationInstruction };
      clearChoice(visit);
      const readBack = `To confirm, you'd like to cancel your ${VISIT_TYPES[visit.appointment.visitType].toLowerCase()} on ${spokenSlot(calendar, visit.appointment.slotId)}. Shall I cancel it?`;
      visit.review = { id: randomBytes(4).toString('hex'), kind: 'cancel', readBack };
      changed(visit, name, 'Proposed cancellation');
      return { status: 'confirmation_required', reviewId: visit.review.id, readBack, instruction: 'Read readBack word for word, then wait. Call respondToReview with the caller answer.' };
    }
    case 'respondToReview': {
      const blocked = requireVerified(visit);
      if (blocked) return blocked;
      return decide(visit, body.reviewId, body.decision, 'voice');
    }
    case 'transferToFrontDesk': {
      const reason = TRANSFER_REASONS.includes(body.reason as never) ? String(body.reason) : 'other';
      const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 400) : '';
      if (!summary) throw new DentalError('Include a one or two sentence briefing for the front desk.');
      clearChoice(visit);
      visit.handoff = { reason, summary, at: Date.now() };
      changed(visit, name, `Front desk summary saved: ${summary}`);
      const liveTransfer = canTransfer(visit.channel);
      return liveTransfer
        ? { status: 'briefing_saved', liveTransfer, instruction: 'Tell the caller you are transferring them to the front desk now, then transfer the call.' }
        : { status: 'briefing_saved', liveTransfer, frontDesk: CLINIC.frontDesk, instruction: 'Say that a demo summary was saved on screen and no staff member was notified. No live transfer is possible. Give the fictional front desk number if requested.' };
    }
    case 'reportCallOutcome': {
      if (!CALL_OUTCOMES.includes(body.outcome as never)) throw new DentalError('Unknown outcome.');
      // A refusal of optional help cannot undo an already handled reminder.
      const handled = visit.attendance !== 'unknown' || visit.lastDecision?.result === 'decline' || Boolean(visit.handoff);
      const outcome = body.outcome === 'declined' && handled ? 'completed' : body.outcome as (typeof CALL_OUTCOMES)[number];
      finishVisit(visit, outcome, name);
      if (body.outcome === 'voicemail') return { status: 'recorded', instruction: `Leave one short message with no appointment details: "Hi, this is Riley from ${CLINIC.name} calling for ${visit.patient.first}. Please call us back at ${CLINIC.frontDesk}." Then end the call.` };
      if (body.outcome === 'wrong_person') return { status: 'recorded', instruction: 'Share nothing else. Apologize briefly and end the call.' };
      return { status: 'recorded', outcome, instruction: 'Say a brief goodbye.' };
    }
    default: throw new DentalError('Unknown tool.', 404);
  }
}

/** Operator view for this browser's own screen. The fictional patient card lets the tester role-play. */
export function visitView(visit: Visit) {
  const { calendar } = visit;
  return {
    id: visit.id, channel: visit.channel, phone: visit.phone && maskPhone(visit.phone), revision: visit.revision,
    patient: { name: `${visit.patient.first} ${visit.patient.last}`, dateOfBirth: visit.patient.dateOfBirth },
    appointment: { ...appointmentView(visit), slotId: visit.appointment.slotId, originalSlotId: visit.appointment.originalSlotId, original: spokenSlot(calendar, visit.appointment.originalSlotId) },
    bookingIntent: visit.bookingIntent, identity: visit.identity, attendance: visit.attendance, outcome: visit.outcome, handoff: visit.handoff,
    review: visit.review ? { id: visit.review.id, kind: visit.review.kind, slotId: visit.review.slotId, readBack: visit.review.readBack } : null,
    days: calendar.days.map(date => ({ date, slots: HOURS.map(hour => {
      const id = `${date}T${String(hour).padStart(2, '0')}`;
      const holder = calendar.slots.get(id)!.holder;
      return { id, hour, state: holder === visit.id ? 'mine' : holder === 'open' ? (visit.offered.includes(id) ? 'offered' : 'open') : 'booked' };
    }) })),
    events: visit.events,
  };
}
