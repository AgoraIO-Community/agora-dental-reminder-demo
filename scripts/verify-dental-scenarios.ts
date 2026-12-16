import assert from 'node:assert/strict';
import { confirmFromScreen, createCalendar, createVisit, executeTool, openSlotIds, visitView, type Visit } from '../lib/dental/calendar';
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
  let target = '';
  run('reschedule', [
    ['verifyPatientIdentity', dob(moving), 'verified'],
    ['recordAttendance', { attendance: 'not_attending' }, 'recorded'],
    ['findOpenings', { date: 'any', period: 'any' }, result => { target = (result.openings as { slotId: string }[])[0].slotId; }],
  ], moving);
  const prepared = executeTool('prepareReschedule', moving, { slotId: target });
  assert.equal(prepared.status, 'confirmation_required');
  assert.match(String(prepared.readBack), /Shall I make that change\?/);
  const reviewId = String(prepared.reviewId);
  assert.equal(moving.appointment.slotId, before, 'preparing does not change anything');
  assert.equal(executeTool('respondToReview', moving, { reviewId, decision: 'unclear' }).status, 'still_pending');
  assert.equal(executeTool('respondToReview', moving, { reviewId, decision: 'confirm' }).status, 'confirmed');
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
  const a = executeTool('prepareReschedule', first, { slotId: slot });
  const b = executeTool('prepareReschedule', second, { slotId: slot });
  assert.equal(executeTool('respondToReview', first, { reviewId: a.reviewId, decision: 'confirm' }).status, 'confirmed');
  assert.ok(choices.includes(first.appointment.originalSlotId), 'the next contact can select the newly released slot');
  assert.equal(executeTool('respondToReview', second, { reviewId: b.reviewId, decision: 'confirm' }).status, 'slot_taken');

  // A cancelled visit no longer owns the slot, even if it still remembers its old time.
  const release = executeTool('prepareCancellation', first, {});
  assert.equal(executeTool('respondToReview', first, { reviewId: release.reviewId, decision: 'confirm' }).status, 'confirmed');
  const reuse = executeTool('prepareReschedule', second, { slotId: slot });
  assert.equal(executeTool('respondToReview', second, { reviewId: reuse.reviewId, decision: 'confirm' }).status, 'confirmed');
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
  const booked = [...guarded.calendar.slots.entries()].find(([, value]) => value.holder === 'other')![0];
  assert.equal(executeTool('prepareReschedule', guarded, { slotId: booked }).status, 'slot_unavailable');
  assert.throws(() => executeTool('respondToReview', guarded, { reviewId: 'stale', decision: 'confirm' }), DentalError);
}

console.log('Dental call scenarios passed across 25 random calendars: confirm, reschedule, identity lockout with hand-off, wrong person, voicemail, shared-calendar conflict, screen confirmation and tool misuse.');
