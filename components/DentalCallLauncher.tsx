'use client';

import { dentalEndpoint, embeddedPreview } from '@/lib/dental/preview';

import { useEffect, useState } from 'react';
import { ArrowUpRight, CalendarCheck, CalendarClock, CalendarX, Loader2, Mic, Phone, Settings2, ShieldCheck } from 'lucide-react';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { UseCaseRequestLink } from './DemoFeedback';
import type { ScenarioPresentation } from '@/lib/presentation';
import { DentalVisitPanel, type DentalVisit } from './DentalVisitPanel';
import '../styles/dental.css';

type Contact = { phone: string; name?: string };
type Campaign = { id: string; status: string; createdAt: string; scheduledAt: string | null; contacts: (Contact & { status: string; connection?: string })[]; message?: string };
type Bootstrap = { settingsEnabled: boolean; mode: 'browser' | 'phone' | 'incomplete'; configuration: { source: string; ready: boolean; missing: string[]; callerNumber?: string }; toolsEnabled?: boolean; frontDeskTransfer?: boolean; campaigns: Campaign[]; visits?: DentalVisit[] };
const emptySettings = { number: '', hostname: '', transport: 'tls', port: '5061', username: '', password: '' };
const terminal = new Set(['completed', 'canceled', 'failed']);

class RequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json();
  if (!response.ok) throw new RequestError(body.error || 'The request could not be completed.', response.status);
  return body as T;
}
const jsonPost = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** This deliberately accepts a small CSV contract: phone,name; quoted fields support commas. */
function parseContacts(csv: string): Contact[] {
  const rows = csv.trim().split(/\r?\n/).filter(line => line.trim()).map(line => {
    const columns: string[] = []; let current = ''; let quoted = false;
    for (let index = 0; index < line.length; index++) {
      const char = line[index];
      if (char === '"' && line[index + 1] === '"' && quoted) { current += '"'; index++; }
      else if (char === '"') quoted = !quoted;
      else if (char === ',' && !quoted) { columns.push(current.trim()); current = ''; }
      else current += char;
    }
    if (quoted) throw new Error('Close each quoted CSV field on the same line.');
    columns.push(current.trim());
    if (columns.length > 2) throw new Error('Use only phone and optional name columns.');
    return columns;
  });
  if (rows[0]?.[0].toLowerCase() === 'phone') rows.shift();
  return rows.map(([phone, name]) => ({ phone, ...(name ? { name } : {}) }));
}

export function DentalCallLauncher({ scenario, isLoading, error, onStart, onBuild, onRequestUseCase }: {
  scenario: ScenarioPresentation; isLoading: boolean; error: string | null; onStart: () => void;
  onBuild: React.MouseEventHandler<HTMLButtonElement>; onRequestUseCase: () => void;
}) {
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [visits, setVisits] = useState<DentalVisit[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [setupAttempt, setSetupAttempt] = useState(0);
  const [streamLost, setStreamLost] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState(emptySettings);
  const [settingsError, setSettingsError] = useState('');
  const [saving, setSaving] = useState(false);
  const [inputMode, setInputMode] = useState<'single' | 'csv'>('single');
  const [phone, setPhone] = useState('');
  const [csv, setCsv] = useState('');
  const [delay, setDelay] = useState('0');
  const [review, setReview] = useState<{ contacts: Contact[]; scheduledAt: string | null; requestId: string } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [submissionUncertain, setSubmissionUncertain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [embedded, setEmbedded] = useState(false);
  const [zone, setZone] = useState('America/New_York');

  const applyBootstrap = (data: Bootstrap) => { setBootstrap(data); setCampaigns(data.campaigns); setVisits(data.visits ?? []); setLoadError(false); };
  useEffect(() => {
    let cancelled = false;
    setEmbedded(embeddedPreview());
    setZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    let stream: EventSource | null = null;
    request<Bootstrap>(dentalEndpoint('/api/dental/bootstrap')).then(data => {
      if (cancelled) return;
      applyBootstrap(data);
      // Shared browser appointments subscribe only while the appointment desk is open.
      if (!data.settingsEnabled) return;
      stream = new EventSource(dentalEndpoint('/api/dental/events'));
      stream.addEventListener('snapshot', event => {
        try { const data = JSON.parse((event as MessageEvent).data); setCampaigns(data.campaigns); setVisits(data.visits ?? []); setStreamLost(false); }
        catch { setStreamLost(true); }
      });
      stream.onopen = () => setStreamLost(false);
      stream.onerror = () => setStreamLost(true);
    }).catch(() => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; stream?.close(); };
  }, [setupAttempt]);

  const makeReview = () => {
    setActionError('');
    try {
      const contacts = inputMode === 'single' ? [{ phone: phone.trim() }] : parseContacts(csv);
      if (contacts.length < 1 || contacts.length > 5) throw new Error('Add between one and five phone numbers.');
      if (contacts.some(contact => !/^\+[1-9]\d{7,14}$/.test(contact.phone))) throw new Error('Use international format, such as +14155550100, without spaces.');
      if (new Set(contacts.map(contact => contact.phone)).size !== contacts.length) throw new Error('Remove duplicate phone numbers before continuing.');
      const now = Date.now();
      // Preview campaigns accept whole minutes. Confirm the exact minute sent to the server.
      const target = now + Number(delay) * 60_000;
      const scheduledMinute = Math.min(Math.ceil(target / 60_000), Math.floor((now + 300_000) / 60_000)) * 60_000;
      const scheduledAt = Number(delay) ? new Date(scheduledMinute).toISOString() : null;
      setReview({ contacts, scheduledAt, requestId: crypto.randomUUID() }); setConfirmed(false); setSubmissionUncertain(false);
    } catch (reason) { setActionError((reason as Error).message); }
  };
  const mergeCampaign = (campaign: Campaign) => setCampaigns(previous => [campaign, ...previous.filter(item => item.id !== campaign.id)]);
  const submitCampaign = async () => {
    if (!review || !confirmed || busy) return;
    setBusy(true); setActionError(''); setSubmissionUncertain(true);
    try {
      const result = await request<{ campaign: Campaign }>('/api/dental/campaigns', jsonPost({ ...review, confirmed: true }));
      mergeCampaign(result.campaign); setSubmissionUncertain(false); setReview(null); setConfirmed(false); setPhone(''); setCsv('');
    } catch (reason) {
      if (reason instanceof RequestError && reason.status < 500) setSubmissionUncertain(false);
      setActionError((reason as Error).message);
    }
    finally { setBusy(false); }
  };
  const campaignAction = async (id: string, action: 'cancel' | 'refresh') => {
    setBusy(true); setActionError('');
    try { mergeCampaign((await request<{ campaign: Campaign }>(`/api/dental/campaigns/${encodeURIComponent(id)}/${action}`, jsonPost({}))).campaign); }
    catch (reason) { setActionError((reason as Error).message); }
    finally { setBusy(false); }
  };
  const saveSettings = async (clear = false) => {
    setSaving(true); setSettingsError('');
    try {
      const data = await request<Bootstrap>('/api/dental/settings', clear ? { method: 'DELETE' } : jsonPost({ ...settings, port: Number(settings.port) }));
      applyBootstrap(data); setSettings(emptySettings); setSettingsOpen(false); setReview(null);
    } catch (reason) { setSettingsError((reason as Error).message); }
    finally { setSaving(false); setSettings(previous => ({ ...previous, password: '' })); }
  };
  const timeLabel = (value: string | null) => value ? new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : 'As soon as you confirm';

  const tools = bootstrap?.toolsEnabled;
  const examples = [
    { icon: CalendarCheck, title: 'Confirm attendance', text: 'I’ll be there. When should I arrive?' },
    { icon: CalendarClock, title: 'Reschedule', text: tools ? 'Do you have an opening next Friday morning?' : 'I’d prefer a Friday morning instead.' },
    { icon: CalendarX, title: 'Cancel a visit', text: 'I can’t make it. Can we cancel this visit?' },
  ];

  return <section className="dental-launcher">
    <div className="dental-hero">
      <div className="dental-intro">
        <h2>{scenario.name}</h2>
        <p>{tools
          ? 'Talk to Riley at Agora Harbor Dental. Confirm, move or cancel a visit on a fictional clinic calendar.'
          : 'Practice a reminder call with Riley at Agora Harbor Dental. Discuss your plans without changing any appointments.'}</p>
        <div className="dental-hero-actions">
          <Button disabled={isLoading || !bootstrap} aria-busy={isLoading} onClick={onStart}>
            {isLoading ? <Loader2 className="animate-spin" /> : <Mic />}
            {isLoading ? 'Connecting…' : 'Start browser reminder'}
          </Button>
          {!embedded && <Button variant="outline" onClick={onBuild}>Build Now <ArrowUpRight /></Button>}
        </div>
        <p className="dental-hint">Microphone required · 10-minute session · No phone call</p>
        {error && <div className="dental-error" role="alert">{error}</div>}
      </div>
      <div className="dental-art" aria-hidden="true" />
    </div>
    {!bootstrap && !loadError ? <p role="status" className="demo-note">Checking call configuration…</p> : null}
    {loadError && <div className="dental-error flex flex-wrap items-center gap-3" role="alert">
      <span>Could not load the reminder settings.</span>
      <Button size="sm" variant="outline" onClick={() => { setLoadError(false); setSetupAttempt(n => n + 1); }}>Retry setup</Button>
    </div>}
    {bootstrap?.mode === 'incomplete' ? <div className="dental-error" role="alert">Phone setup is incomplete: {bootstrap.configuration.missing.join(', ')}. Check phone settings or start a browser reminder.</div> : null}
    {bootstrap?.mode === 'phone' ? <div className="dental-card dental-outbound">
      <div className="dental-section-title"><h3>Send a reminder call</h3><span className="dental-mode"><Phone size={13} /> Phone ready</span></div>
      <p className="dental-muted">Real calls using your configured phone service. Only call numbers you have permission to test.</p>
      {!bootstrap.toolsEnabled && <p className="demo-note">General reminders only. Calendar tools are unavailable, so calls cannot confirm or change appointments.</p>}
      {bootstrap.configuration.callerNumber ? <p className="dental-muted">Caller: {bootstrap.configuration.callerNumber}</p> : null}
      {review ? <div className="dental-form">
        <h4>Review this call list</h4><ul className="dental-contact-list">{review.contacts.map(contact => <li key={contact.phone}><span>{contact.phone}{contact.name ? <small>{contact.name}</small> : null}</span></li>)}</ul>
        <p>{timeLabel(review.scheduledAt)} <span className="dental-muted">({zone})</span></p>
        <p className="dental-muted">Calls are queued sequentially. This is the campaign start time; later recipients are called afterward.</p>
        <label className="dental-consent"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />I authorize this demo to call exactly these numbers at the time shown, and have permission from each recipient.</label>
        <div className="dental-actions"><Button disabled={!confirmed || busy} onClick={submitCampaign}>{busy ? <Loader2 className="animate-spin" /> : <Phone size={16} />}{busy ? 'Submitting…' : 'Confirm and call'}</Button><Button variant="outline" disabled={busy || submissionUncertain} onClick={() => setReview(null)}>Edit</Button></div>
        <p className="dental-muted">If submission is interrupted, retry here with the same request. Editing stays locked until its outcome is known; do not create another call list.</p>
      </div> : <div className="dental-form">
        <div className="dental-tabs" aria-label="Recipient input"><Button size="sm" variant="ghost" aria-pressed={inputMode === 'single'} onClick={() => setInputMode('single')}>One phone</Button><Button size="sm" variant="ghost" aria-pressed={inputMode === 'csv'} onClick={() => setInputMode('csv')}>CSV · up to 5</Button></div>
        {inputMode === 'single' ? <label className="dental-field"><span>Phone number</span><input className="dental-input" type="tel" autoComplete="tel" placeholder="+14155550100" value={phone} onChange={event => setPhone(event.target.value)} /><small>Include country code. This will place a real call.</small></label> : <div className="dental-field"><label htmlFor="dental-csv">Phone list</label><textarea id="dental-csv" className="dental-input" placeholder={'phone,name\n+14155550100,Alex'} value={csv} onChange={event => setCsv(event.target.value)} /><input aria-label="Upload phone list CSV" className="dental-input" type="file" accept=".csv,text/csv" onChange={async event => { const file = event.target.files?.[0]; if (!file) return; if (file.size > 10_000) { setActionError('Use a CSV smaller than 10 KB.'); return; } setCsv(await file.text()); }} /><small>Columns: phone and optional name. Five unique numbers is this demo’s limit, not an Agora limit.</small></div>}
        <label className="dental-field"><span>When should we call?</span><select className="dental-input" value={delay} onChange={event => setDelay(event.target.value)}><option value="0">Now</option>{[1, 2, 3, 4, 5].map(minutes => <option key={minutes} value={minutes}>In {minutes} minute{minutes > 1 ? 's' : ''}</option>)}</select><small>Choose a time within five minutes. Review the exact minute in {zone} before calling.</small></label>
        <div><Button disabled={busy} onClick={makeReview}>Review call list</Button></div>
      </div>}
    </div> : null}
    {campaigns.map(campaign => <div className="dental-card" key={campaign.id}>
      <div className="dental-campaign-header"><h3>Reminder campaign</h3><span className="dental-status">{campaign.status}</span></div><p className="dental-muted">{timeLabel(campaign.scheduledAt)}</p>
      <ul className="dental-contact-list">{campaign.contacts.map((contact, index) => <li key={`${contact.phone}-${index}`}><span>{contact.name || contact.phone}{contact.name ? <small>{contact.phone}</small> : null}</span><span className="dental-muted">{contact.status}{contact.connection && ` · ${contact.connection}`}</span></li>)}</ul>
      {campaign.message ? <p className="dental-muted">{campaign.message}</p> : null}
      <p className="dental-muted">Calls are queued sequentially. Later recipients may be called after the selected start time. Campaign running does not mean a recipient has answered.</p>
      {!terminal.has(campaign.status) ? <div className="dental-actions"><Button size="sm" variant="outline" disabled={busy} onClick={() => campaignAction(campaign.id, 'cancel')}>Cancel remaining calls</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => campaignAction(campaign.id, 'refresh')}>Check status</Button></div> : null}
      {!terminal.has(campaign.status) ? <p className="dental-muted">Cancellation stops pending calls. An active call may continue.</p> : null}
    </div>)}
    {bootstrap?.toolsEnabled && visits.filter(visit => visit.channel === 'phone').map(visit => <div className="dental-card" key={visit.id}><div className="dental-section-title"><h3>Call to {visit.phone}</h3><span className="dental-muted">Answer as {visit.patient.name}, born {visit.patient.dateOfBirth}</span></div><DentalVisitPanel visit={visit} /></div>)}
    {streamLost ? <p className="dental-error" role="status">Live status disconnected. Reconnecting automatically; the last status may be out of date.</p> : null}
    {actionError ? <div className="dental-error" role="alert">{actionError}</div> : null}
    <section className="dental-examples" aria-labelledby="dental-prompts">
      <h3 id="dental-prompts">Try saying</h3>
      <ul>{examples.map(({ icon: Icon, title, text }) => (
        <li key={title}>
          <h4><Icon size={18} aria-hidden="true" />{title}</h4>
          <p>“{text}”</p>
        </li>
      ))}</ul>
    </section>
    <footer className="dental-options">
      {bootstrap?.settingsEnabled && <Button size="sm" variant="ghost" onClick={() => setSettingsOpen(true)}>
        <Settings2 /> Phone settings
      </Button>}
      <p><ShieldCheck size={16} aria-hidden="true" />{tools ? 'Demo appointments only. No clinic records change.' : 'Conversation only. No changes are saved.'}</p>
    </footer>
    <UseCaseRequestLink onOpen={onRequestUseCase} />
    <Dialog open={settingsOpen} onOpenChange={open => { if (saving) return; setSettingsOpen(open); if (!open) { setSettings(emptySettings); setSettingsError(''); } }}><DialogContent className="dental-settings"><DialogHeader><DialogTitle>Phone service settings</DialogTitle><DialogDescription>Bring your Twilio SIP trunk. These settings stay on the server for this browser session and expire when it restarts. No credentials are saved in browser storage.</DialogDescription></DialogHeader>
      <form className="dental-form" onSubmit={event => { event.preventDefault(); void saveSettings(); }}>
        <label className="dental-field"><span>Caller phone number</span><input required className="dental-input" type="tel" value={settings.number} placeholder="+14155550100" onChange={event => setSettings({ ...settings, number: event.target.value })} /></label>
        <label className="dental-field"><span>Twilio SIP termination hostname</span><input required className="dental-input" value={settings.hostname} placeholder="your-trunk.pstn.twilio.com" onChange={event => setSettings({ ...settings, hostname: event.target.value })} /></label>
        <div className="dental-settings-grid"><label className="dental-field"><span>Transport</span><select className="dental-input" value={settings.transport} onChange={event => setSettings({ ...settings, transport: event.target.value, port: event.target.value === 'tls' ? '5061' : '5060' })}><option value="tls">TLS</option><option value="tcp">TCP</option><option value="udp">UDP</option></select></label><label className="dental-field"><span>Port</span><input required className="dental-input" type="number" min="1" max="65535" value={settings.port} onChange={event => setSettings({ ...settings, port: event.target.value })} /></label></div>
        <details><summary>SIP credentials (if your trunk requires them)</summary><div className="dental-form"><label className="dental-field"><span>SIP username</span><input className="dental-input" autoComplete="off" value={settings.username} onChange={event => setSettings({ ...settings, username: event.target.value })} /></label><label className="dental-field"><span>SIP password</span><input className="dental-input" type="password" autoComplete="new-password" value={settings.password} onChange={event => setSettings({ ...settings, password: event.target.value })} /></label><p className="dental-muted">These are SIP credentials, not your Twilio Account SID or Auth Token.</p></div></details>
        {settingsError ? <div className="dental-error" role="alert">{settingsError}</div> : null}
        <div className="dental-actions"><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save for this session'}</Button>{bootstrap?.configuration.source === 'session' ? <Button type="button" variant="outline" disabled={saving} onClick={() => saveSettings(true)}>Clear settings</Button> : null}</div>
        <p className="dental-muted">Saving does not place a call. Your carrier may charge for real calls. Server environment credentials are never shown here.</p>
      </form>
    </DialogContent></Dialog>
  </section>;
}
