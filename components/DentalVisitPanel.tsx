'use client';

import { dentalEndpoint } from '@/lib/dental/preview';

import { useEffect, useState } from 'react';
import { CalendarDays, ChevronDown, Headset, ShieldCheck, ShieldX, UserRound } from 'lucide-react';
import { Button } from './ui/button';

export type DentalVisit = {
  id: string; channel: 'browser' | 'phone'; phone?: string; revision: number;
  patient: { name: string; dateOfBirth: string };
  appointment: { status: string; visit: string; dentist: string; when?: string; original: string; slotId: string; originalSlotId: string };
  identity: { verified: boolean; attempts: number; locked: boolean };
  attendance: string; outcome?: string;
  bookingIntent?: 'clarify' | 'additional' | 'replace' | 'authorized';
  handoff?: { reason: string; summary: string; at: number };
  review: { id: string; kind: 'reschedule' | 'cancel'; slotId?: string; readBack: string } | null;
  days: { date: string; slots: { id: string; hour: number; state: 'mine' | 'offered' | 'open' | 'booked' }[] }[];
  events: { at: number; tool: string; detail: string }[];
};

// Keep the last committed view during reconnect and take one final snapshot on hang-up.
export function useDentalVisit(id: string | undefined, ended: boolean) {
  const [visit, setVisit] = useState<DentalVisit>();
  const [disconnected, setDisconnected] = useState(false);
  useEffect(() => {
    setDisconnected(false);
    if (!id) return;
    const stream = new EventSource(dentalEndpoint('/api/dental/events'));
    stream.addEventListener('snapshot', event => {
      try {
        const visits: DentalVisit[] = JSON.parse((event as MessageEvent).data).visits;
        const current = visits.find(v => v.id === id);
        if (!current) return setDisconnected(true);
        setVisit(previous => previous?.id === id && previous.revision > current.revision ? previous : current);
        setDisconnected(false);
        if (ended) stream.close();
      } catch { setDisconnected(true); }
    });
    stream.onerror = () => setDisconnected(true);
    return () => stream.close();
  }, [id, ended]);
  return { visit: visit?.id === id ? visit : undefined, disconnected };
}

const dob = (value: string) => new Date(value + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
const day = (value: string) => new Date(value + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'numeric', day: 'numeric' }).replace(',', '');
const longDay = (value: string) => new Date(value + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
const hour = (value: number) => `${value % 12 || 12}${value < 12 ? 'a' : 'p'}`;
/** Short slot label from an ID such as 2026-12-17T14: Thu, Dec 17 · 2 PM. */
const slotLabel = (id: string) => `${new Date(id.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })} · ${Number(id.slice(11)) % 12 || 12} ${Number(id.slice(11)) < 12 ? 'AM' : 'PM'}`;
const label = (value: string) => value.replace(/_/g, ' ');
const ATTENDANCE_LABEL: Record<string, string> = { unknown: 'Attendance not asked', attending: 'Will attend', not_attending: 'Can’t attend', undecided: 'Undecided' };
const STATUS_LABEL: Record<string, string> = { unconfirmed: 'Unconfirmed', confirmed: 'Confirmed', rescheduled: 'Rescheduled', cancelled: 'Cancelled' };

/**
 * full: sidebar and launcher (one or two columns by its own width).
 * compact: small screens, where the calendar and agent actions collapse under the summary.
 */
export function DentalVisitPanel({ visit, live = true, variant = 'full', onDecided }: { visit?: DentalVisit; live?: boolean; variant?: 'full' | 'compact'; /** Tells the live agent what the caller chose on screen. */ onDecided?: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!visit) return null;
  const decide = async (action: 'replace' | 'additional' | 'keep' | 'confirm' | 'decline') => {
    const body = action === 'confirm' || action === 'decline'
      ? { reviewId: visit.review?.id, decision: action }
      : { revision: visit.revision, choice: action };
    setBusy(true); setError('');
    try {
      const response = await fetch(dentalEndpoint(`/api/dental/visits/${encodeURIComponent(visit.id)}/review`), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok || !['confirmed', 'kept_original', 'replacement_authorized', 'additional_unsupported'].includes(result.status)) {
        setError(result.error ?? 'Could not save that choice. Check the current appointment.');
        return;
      }
      if (result.status === 'replacement_authorized') {
        onDecided?.('I chose to move this visit on screen. Please check the appointment and help me choose a time.');
        return;
      }
      if (result.status === 'additional_unsupported') {
        onDecided?.('I chose to keep my appointment. I understand separate visits require the front desk.');
        return;
      }
      onDecided?.(result.status === 'kept_original' ? 'I chose to keep my original appointment on screen.' : result.appointment.status === 'cancelled' ? 'I just confirmed the cancellation on screen.' : 'I just confirmed the new time on screen.');
    } catch { setError('Could not save that choice. Check your connection and try again.'); }
    finally { setBusy(false); }
  };
  const compact = variant === 'compact';
  const identityState = visit.identity.locked ? 'locked' : visit.identity.verified ? 'verified' : 'pending';
  const offered = visit.days.flatMap(item => item.slots.filter(slot => slot.state === 'offered').map(slot => `${day(item.date)} ${hour(slot.hour)}`));
  const summary = <div className="dental-card dental-summary">
    {visit.channel === 'browser' ? <p className="dental-roleplay"><UserRound size={14} aria-hidden="true" /><span>You are <strong>{visit.patient.name}</strong> · born {compact ? new Date(visit.patient.dateOfBirth + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC' }) : dob(visit.patient.dateOfBirth)}</span></p> : null}
    <div className="dental-section-title"><h3>{visit.appointment.visit}</h3><span className="dental-status" data-state={visit.appointment.status}>{STATUS_LABEL[visit.appointment.status] ?? label(visit.appointment.status)}</span></div>
    <p className="dental-when">{visit.appointment.status === 'cancelled' ? 'Cancelled' : compact ? slotLabel(visit.appointment.slotId) : visit.appointment.when}<span> · {visit.appointment.dentist}</span></p>
    {visit.appointment.slotId !== visit.appointment.originalSlotId ? <p className="dental-muted">Was {compact ? slotLabel(visit.appointment.originalSlotId) : visit.appointment.original}</p> : null}
    <ul className="dental-chips" aria-label="Call progress">
      <li className="dental-mode" data-state={identityState}>{identityState === 'locked' ? <ShieldX size={13} aria-hidden="true" /> : identityState === 'verified' ? <ShieldCheck size={13} aria-hidden="true" /> : null}{identityState === 'locked' ? 'Locked' : identityState === 'verified' ? 'Verified' : 'Not verified'}</li>
      <li className="dental-mode" data-state={visit.attendance === 'not_attending' ? 'declined' : undefined}>{ATTENDANCE_LABEL[visit.attendance] ?? label(visit.attendance)}</li>
      {visit.outcome ? <li className="dental-mode">Call {label(visit.outcome)}</li> : null}
    </ul>
    {visit.bookingIntent && !visit.review && !visit.outcome && (
      <div className="dental-review" role="status">
        {visit.bookingIntent === 'additional' ? (
          <p>Your original time is unchanged. This demo can’t add a visit. Contact the front desk for a separate appointment.</p>
        ) : visit.bookingIntent === 'authorized' ? (
          <><p>Choose a new time with the assistant. Your current time stays booked until you confirm.</p>
            {live && <div className="dental-actions"><Button size="sm" variant="outline" disabled={busy} onClick={() => decide('keep')}>Keep original</Button></div>}
          </>
        ) : (
          <><p>Move this visit or keep it and ask the front desk about a separate visit?</p>
            {live && <div className="dental-actions">
              <Button size="sm" disabled={busy} onClick={() => decide('replace')}>Move this visit</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => decide('additional')}>Separate visit</Button>
            </div>}
          </>
        )}
      </div>
    )}
    {visit.review ? <div className="dental-review" role="status" aria-live="polite"><p>{compact ? (visit.review.kind === 'cancel' ? 'Cancel this visit?' : (visit.review.slotId ? `Move to ${slotLabel(visit.review.slotId)}?` : visit.review.readBack)) : visit.review.readBack}</p>{live ? <div className="dental-actions"><Button size="sm" disabled={busy} onClick={() => decide('confirm')}>{visit.review.kind === 'cancel' ? 'Confirm cancellation' : 'Confirm new time'}</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => decide('decline')}>Keep original</Button></div> : null}</div> : null}
    {!visit.review && offered.length && !compact ? <p className="dental-offered" role="status">Offered: {offered.join(', ')}</p> : null}
    {visit.handoff ? <div className="dental-handoff"><Headset size={15} aria-hidden="true" /><div><strong>Front desk summary saved · {label(visit.handoff.reason)}</strong>{compact ? null : <p>{visit.handoff.summary}</p>}</div></div> : null}
    {error ? <div className="dental-error" role="alert">{error}</div> : null}
  </div>;
  const calendar = <div className="dental-card dental-calendar-card">
    <div className="dental-section-title"><h3><CalendarDays size={15} aria-hidden="true" /> Clinic calendar</h3><span className="dental-muted">New York · fictional</span></div>
    <div className="dental-calendar" role="table" aria-label="Clinic calendar">
      <div role="row" className="dental-calendar-row"><span role="columnheader"><span className="sr-only">Day</span></span>{visit.days[0]?.slots.map(slot => <span role="columnheader" key={slot.hour}>{hour(slot.hour)}</span>)}</div>
      {visit.days.map(item => <div role="row" className="dental-calendar-row" key={item.date}><span role="rowheader" title={longDay(item.date)}>{day(item.date)}</span>{item.slots.map(slot => <span role="cell" key={slot.id} className="dental-slot" data-state={slot.state} aria-label={`${longDay(item.date)} ${hour(slot.hour)}: ${slot.state === 'mine' ? 'this appointment' : slot.state}`} />)}</div>)}
    </div>
    <p className="dental-legend" aria-hidden="true"><span data-state="mine" />Appointment<span data-state="offered" />Offered<span data-state="open" />Open<span data-state="booked" />Booked</p>
  </div>;
  const events = visit.events.length ? <details className="dental-card dental-events"><summary>Agent actions ({visit.events.length})<ChevronDown size={16} /></summary><ol>{[...visit.events].reverse().map(event => <li key={`${event.at}-${event.tool}`}><code>{event.tool}</code><span>{event.detail}</span></li>)}</ol></details> : null;
  return <section className="dental-visit" data-variant={variant} aria-label="Appointment desk">
    {summary}
    {variant === 'compact'
      ? <details className="dental-more"><summary>Calendar{visit.events.length ? ` and ${visit.events.length} agent action${visit.events.length > 1 ? 's' : ''}` : ''}<ChevronDown size={16} /></summary><div className="dental-more-body">{calendar}{events}</div></details>
      : <div className="dental-visit-grid">{calendar}{events}</div>}
  </section>;
}
