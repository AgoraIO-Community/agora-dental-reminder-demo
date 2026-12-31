import assert from 'node:assert/strict';
import { chooseBookingFromScreen, visitsOwnedBy, confirmFromScreen, createCalendar, createVisit, executeTool, openSlotIds, visitView, type Visit } from '../lib/dental/calendar';
import { DentalError } from '../lib/dental/state';
import { toolSpecs } from '../lib/dental/tools';

/**
 * Scripted call scenarios against the tool server, the same sequence a model would follow.
 * They prove the server-side guarantees (no details before verification, explicit confirmation,
 * no double booking) for every random calendar; they do not evaluate model speech.
 */
type Step = [tool: string, args: Record<string, unknown>, expect: string | ((result: Record<string, unknown>, visit: Visit) => void)];
const run = (name: string, steps: Step[], visit = createVisit(createCalendar(), 'scenario-owner', 'browser')) => {
  for (const [tool, args, expect] of steps) {
    const result = executeTool(tool, visit, args);
    if (typeof expect === 'string') assert.equal(result.status, expect, `${name}: ${tool} returned ${result.status}`);
    else expect(result, visit);
  }
  return visit;
};
const dob = (visit: Visit) => ({ dateOfBirth: visit.patient.dateOfBirth });
const leaks = (visit: Visit, result: unknown) => {
  const text = JSON.stringify(result);
  return text.includes(visit.appointment.dentist) || text.includes(visit.appointment.slotId.slice(0, 10));
};

function checkBookingScope() {
  const owner = 'booking-scope';
  const visit = createVisit(createCalendar(), owner, 'browser');
  const original = structuredClone(visit.appointment);
  const held = () => [...visit.calendar.slots].filter(([, slot]) => slot.holder === visit.id).map(([id]) => id);
  const unchanged = () => {
    assert.equal(visitsOwnedBy(owner).length, 1);
    assert.equal(visitsOwnedBy(owner)[0].id, visit.id);
    assert.deepEqual(visit.appointment, original);
    assert.deepEqual(held(), [original.slotId]);
    assert.equal(visit.attendance, 'unknown');
    assert.equal(visitView(visit).review, null);
    assert.deepEqual(visit.offered, []);
  };
  const request = (text: string) => executeTool('clarifyBooking', visit, { request: text });
  const slotId = openSlotIds(visit.calendar)[0];
  assert.equal(request('I want to make another appointment').status, 'verification_required');
  executeTool('verifyPatientIdentity', visit, dob(visit));
  assert.equal(request('I want to make another appointment').status, 'clarification_required');
  assert.equal(executeTool('findOpenings', visit, { authorized: true }).status, 'clarification_required');
  assert.equal(request('Yes').status, 'clarification_required');
  const extra = request('Keep this appointment and book another one.');
  assert.equal(extra.status, 'additional_unsupported');
  assert.match(String(extra.instruction), /front desk/i);
  assert.equal(executeTool('findOpenings', visit, {}).status, 'additional_unsupported');
  assert.equal(executeTool('prepareReschedule', visit, { slotId, authorized: true }).status, 'additional_unsupported');
  assert.throws(() => executeTool('respondToReview', visit, { reviewId: 'old', decision: 'confirm' }), DentalError);
  unchanged();
  assert.deepEqual(visit.events.map(e => e.tool), ['verifyPatientIdentity', 'clarifyBooking', 'clarifyBooking', 'clarifyBooking']);
  assert.doesNotMatch(JSON.stringify(visit.events), /I want to make another/);
  assert.equal(request('Actually, move my existing appointment.').status, 'replacement_choice_required');
  assert.throws(() => chooseBookingFromScreen(visit, visit.revision, 'yes'), DentalError);
  assert.equal(executeTool('prepareReschedule', visit, { slotId }).status, 'replacement_choice_required');
  unchanged();

  const propose = () => {
    const revision = visit.revision;
    assert.equal(chooseBookingFromScreen(visit, revision, 'replace').status, 'replacement_authorized');
    assert.throws(() => chooseBookingFromScreen(visit, revision, 'replace'), DentalError);
    assert.equal(executeTool('prepareReschedule', visit, { slotId }).status, 'slot_not_offered');
    executeTool('findOpenings', visit, {});
    const review = executeTool('prepareReschedule', visit, { slotId });
    assert.equal(review.status, 'confirmation_required');
    return review.reviewId;
  };
  const stale = propose();
  assert.equal(executeTool('respondToReview', visit, { reviewId: stale, decision: 'confirm', source: 'screen' }).status, 'screen_confirmation_required');
  assert.deepEqual(held(), [original.slotId]);
  assert.equal(request('No, keep this one. I need a second appointment.').status, 'additional_unsupported');
  assert.throws(() => confirmFromScreen(visit, stale, 'confirm'), DentalError);
  assert.throws(() => executeTool('respondToReview', visit, { reviewId: stale, decision: 'confirm' }), DentalError);
  unchanged();
  request('Reschedule this visit instead.');
  const priorTarget = propose();
  const unavailable = [...visit.calendar.slots.entries()].find(([, slot]) => slot.holder === 'other')![0];
  assert.equal(executeTool('prepareReschedule', visit, { slotId: unavailable }).status, 'slot_unavailable');
  assert.throws(() => confirmFromScreen(visit, priorTarget, 'confirm'), DentalError);
  unchanged();
  request('Move my current visit.');
  const current = propose();
  assert.notEqual(stale, current);
  assert.throws(() => confirmFromScreen(visit, stale, 'confirm'), DentalError);
  assert.deepEqual(held(), [original.slotId]);
  assert.equal(confirmFromScreen(visit, current, 'confirm').status, 'confirmed');
  assert.equal(confirmFromScreen(visit, current, 'confirm').status, 'already_decided');
  assert.deepEqual(held(), [slotId]);
  assert.equal(visit.calendar.slots.get(original.slotId)?.holder, 'open');
  assert.equal(visit.appointment.originalSlotId, original.slotId);
  assert.equal(visit.appointment.status, 'rescheduled');
  assert.equal(visitsOwnedBy(owner).length, 1);
  assert.equal(visitsOwnedBy(owner)[0].id, visit.id);
  assert.deepEqual(visit.events.slice(-4).map(e => e.tool), ['screenReplace', 'findOpenings', 'prepareReschedule', 'screenConfirm']);
}

checkBookingScope();

function authorizeMove(visit: Visit) {
  assert.equal(executeTool('clarifyBooking', visit, { request: 'Move my current appointment.' }).status, 'replacement_choice_required');
  assert.equal(chooseBookingFromScreen(visit, visit.revision, 'replace').status, 'replacement_authorized');
  assert.equal(executeTool('findOpenings', visit, { date: 'any', period: 'any' }).status, 'ok');
}

for (let round = 0; round < 25; round++) {
  // Confirms attendance after verification.
  const confirmed = createVisit(createCalendar(), 'scenario-owner', 'browser');
  run('confirm', [
    ['getAppointment', {}, (result, visit) => { assert.equal(result.status, 'verification_required'); assert.equal(leaks(visit, result), false); }],
    ['verifyPatientIdentity', dob(confirmed), 'verified'],
    ['getAppointment', {}, (result, visit) => assert.equal((result.appointment as { dentist: string }).dentist, visit.appointment.dentist)],
    ['recordAttendance', { attendance: 'attending' }, (_, visit) => assert.equal(visit.appointment.status, 'confirmed')],
    ['reportCallOutcome', { outcome: 'completed' }, 'recorded'],
  ], confirmed);

  // Reschedules into an offered opening; the old slot is released and the new one is taken.
  const moving = createVisit(createCalendar(), 'scenario-owner', 'browser');
  const before = moving.appointment.slotId;
  run('reschedule', [
    ['verifyPatientIdentity', dob(moving), 'verified'],
    ['recordAttendance', { attendance: 'not_attending' }, 'recorded'],
  ], moving);
  authorizeMove(moving);
  const target = moving.offered[0];
  const prepared = executeTool('prepareReschedule', moving, { slotId: target });
  assert.equal(prepared.status, 'confirmation_required');
  assert.match(String(prepared.readBack), /Confirm the new time on the appointment desk/);
  const reviewId = String(prepared.reviewId);
  assert.equal(moving.appointment.slotId, before, 'preparing does not change anything');
  assert.equal(executeTool('respondToReview', moving, { reviewId, decision: 'unclear' }).status, 'screen_confirmation_required');
  assert.equal(executeTool('respondToReview', moving, { reviewId, decision: 'confirm' }).status, 'screen_confirmation_required');
  assert.equal(moving.appointment.slotId, before);
  assert.equal(confirmFromScreen(moving, reviewId, 'confirm').status, 'confirmed');
  assert.equal(moving.appointment.slotId, target);
  assert.equal(moving.calendar.slots.get(before)!.holder, 'open');
  assert.ok(visitView(moving).days.every(day => day.slots.every(slot => slot.state !== 'offered')), 'confirmed changes clear offered openings');
  assert.equal(executeTool('respondToReview', moving, { reviewId, decision: 'confirm' }).status, 'already_decided', 'a repeated confirmation is idempotent');

  // Wrong DOB twice locks details and still allows a briefed hand-off.
  const locked = createVisit(createCalendar(), 'scenario-owner', 'browser');
  run('identity lockout', [
    ['verifyPatientIdentity', { dateOfBirth: '1900-01-01' }, result => { assert.equal(result.status, 'not_matched'); assert.equal(JSON.stringify(result).includes(locked.patient.dateOfBirth), false); }],
    ['verifyPatientIdentity', { dateOfBirth: '1900-01-02' }, 'verification_locked'],
    ['verifyPatientIdentity', dob(locked), 'verification_locked'],
    ['getAppointment', {}, (result, visit) => { assert.equal(result.status, 'verification_locked'); assert.equal(leaks(visit, result), false); }],
    ['transferToFrontDesk', { reason: 'identity_not_verified', summary: 'Caller could not verify date of birth and wants to confirm an upcoming visit.' }, result => {
      assert.equal(result.status, 'briefing_saved');
      assert.equal(result.liveTransfer, false);
      assert.match(String(result.instruction), /no staff member was notified/i);
    }],
  ], locked);
  assert.ok(visitView(locked).handoff?.summary);

  // Once a call ends, neither a correct DOB nor another outcome can reopen it.
  for (const outcome of ['voicemail', 'wrong_person', 'declined', 'call_back_later', 'completed']) {
    const ended = createVisit(createCalendar(), 'scenario-owner', 'browser');
    executeTool('verifyPatientIdentity', ended, dob(ended));
    const pending = executeTool('prepareCancellation', ended, {});
    const original = visitView(ended).appointment;
    executeTool('reportCallOutcome', ended, { outcome });
    assert.throws(() => confirmFromScreen(ended, pending.reviewId, 'confirm'), DentalError, outcome);
    assert.equal(visitView(ended).review, null);
    assert.deepEqual(visitView(ended).appointment, original);
    assert.equal(executeTool('verifyPatientIdentity', ended, dob(ended)).status, 'not_available', outcome);
    assert.equal(executeTool('getAppointment', ended, {}).status, 'not_available');
    executeTool('reportCallOutcome', ended, { outcome: 'completed' });
    assert.equal(visitView(ended).outcome, outcome);
  }

  // Wrong person and voicemail never disclose details, even with a correct DOB afterwards.
  run('wrong person', [
    ['reportCallOutcome', { outcome: 'wrong_person' }, 'recorded'],
    ['getAppointment', {}, (result, visit) => { assert.equal(result.status, 'not_available'); assert.equal(leaks(visit, result), false); }],
  ]);
  run('voicemail', [
    ['reportCallOutcome', { outcome: 'voicemail' }, (result, visit) => { assert.match(String(result.instruction), /no appointment details/); assert.equal(leaks(visit, result), false); }],
    ['verifyPatientIdentity', { dateOfBirth: '1988-03-14' }, 'not_available'],
    ['getAppointment', {}, 'not_available'],
  ]);

  // Two patients on one shared campaign calendar cannot take the same opening.
  const shared = createCalendar();
  const first = createVisit(shared, 'scenario-owner', 'phone', '+14155550101');
  const second = createVisit(shared, 'scenario-owner', 'phone', '+14155550102');
  const slot = openSlotIds(shared)[0];
  const choices = toolSpecs(shared).find(tool => tool.name === 'prepareReschedule')!.properties.slotId.enum as string[];
  for (const visit of [first, second]) executeTool('verifyPatientIdentity', visit, dob(visit));
  authorizeMove(first);
  authorizeMove(second);
  const a = executeTool('prepareReschedule', first, { slotId: slot });
  const b = executeTool('prepareReschedule', second, { slotId: slot });
  assert.equal(confirmFromScreen(first, a.reviewId, 'confirm').status, 'confirmed');
  assert.ok(choices.includes(first.appointment.originalSlotId), 'the next contact can select the newly released slot');
  assert.equal(confirmFromScreen(second, b.reviewId, 'confirm').status, 'slot_taken');

  // A cancelled visit no longer owns the slot, even if it still remembers its old time.
  const release = executeTool('prepareCancellation', first, {});
  assert.equal(executeTool('respondToReview', first, { reviewId: release.reviewId, decision: 'confirm' }).status, 'confirmed');
  authorizeMove(second);
  const reuse = executeTool('prepareReschedule', second, { slotId: slot });
  assert.equal(confirmFromScreen(second, reuse.reviewId, 'confirm').status, 'confirmed');
  const reopened = executeTool('prepareReschedule', first, { slotId: openSlotIds(shared)[0] });
  assert.equal(reopened.status, 'already_cancelled');
  assert.equal(openSlotIds(shared).includes(slot), false);
  assert.equal(visitView(second).appointment.slotId, slot);

  // A clear refusal ends the review. A request for a different time remains actionable.
  const keep = executeTool('prepareCancellation', second, {});
  const kept = executeTool('respondToReview', second, { reviewId: keep.reviewId, decision: 'decline' });
  assert.equal(kept.status, 'kept_original');
  assert.match(String(kept.instruction), /without asking/i);
  assert.equal(visitView(second).review, null);
  assert.equal(visitView(second).appointment.slotId, slot);
  authorizeMove(second);
  const revise = executeTool('prepareReschedule', second, { slotId: openSlotIds(shared)[0] });
  assert.equal(executeTool('respondToReview', second, { reviewId: revise.reviewId, decision: 'change' }).status, 'needs_new_choice');

  // Cancellation from the screen, then the agent's later voice confirmation reports it as done.
  const cancelling = createVisit(createCalendar(), 'scenario-owner', 'browser');
  executeTool('verifyPatientIdentity', cancelling, dob(cancelling));
  const cancel = executeTool('prepareCancellation', cancelling, {});
  const cancelled = confirmFromScreen(cancelling, cancel.reviewId, 'confirm');
  assert.equal(cancelled.status, 'confirmed');
  assert.match(cancelled.instruction, /new booking/i);
  const afterCancel = executeTool('findOpenings', cancelling, { date: 'any', period: 'any' });
  assert.equal(afterCancel.status, 'already_cancelled');
  assert.equal(afterCancel.openings, undefined);
  assert.match(String(executeTool('getAppointment', cancelling, {}).instruction), /new booking/i);
  assert.match(String(executeTool('respondToReview', cancelling, { reviewId: cancel.reviewId, decision: 'confirm' }).instruction), /new booking/i);
  assert.equal(cancelling.appointment.status, 'cancelled');
  assert.equal(executeTool('respondToReview', cancelling, { reviewId: cancel.reviewId, decision: 'confirm' }).status, 'already_decided');
  // Declining optional help after the cancellation is not declining the reminder.
  executeTool('reportCallOutcome', cancelling, { outcome: 'declined' });
  assert.equal(visitView(cancelling).outcome, 'completed');
  const refusal = createVisit(createCalendar(), 'scenario-owner', 'browser');
  executeTool('reportCallOutcome', refusal, { outcome: 'declined' });
  assert.equal(visitView(refusal).outcome, 'declined');

  // Model mistakes surface as errors the model can recover from.
  const guarded = createVisit(createCalendar(), 'scenario-owner', 'browser');
  assert.throws(() => executeTool('verifyPatientIdentity', guarded, { dateOfBirth: 'March 14' }), DentalError);
  executeTool('verifyPatientIdentity', guarded, dob(guarded));
  authorizeMove(guarded);
  const booked = [...guarded.calendar.slots.entries()].find(([, value]) => value.holder === 'other')![0];
  assert.equal(executeTool('prepareReschedule', guarded, { slotId: booked }).status, 'slot_unavailable');
  assert.throws(() => executeTool('respondToReview', guarded, { reviewId: 'stale', decision: 'confirm' }), DentalError);
}

console.log('Dental call scenarios passed across 25 random calendars: confirm, reschedule, identity lockout with hand-off, wrong person, voicemail, shared-calendar conflict, screen confirmation and tool misuse.');
