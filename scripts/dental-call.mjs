#!/usr/bin/env node
// Place one reminder call through the RUNNING app, then follow its status and agent actions.
// Usage: pnpm dental:call +14155550100 --yes [--base http://localhost:3000] [--in 2]
// The app owns the fictional calendar and tool state, so this script uses its HTTP API rather than the SDK.
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2);
const flag = name => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const phone = args.find(value => value.startsWith('+'));
const base = (flag('--base') ?? 'http://localhost:3000').replace(/\/$/, '');
const minutes = Number(flag('--in') ?? 0);
if (!phone || !/^\+[1-9]\d{7,14}$/.test(phone) || !Number.isInteger(minutes) || minutes < 0 || minutes > 5) {
  console.error('Usage: pnpm dental:call +14155550100 --yes [--base http://localhost:3000] [--in 0-5]');
  process.exit(2);
}
if (!args.includes('--yes')) {
  console.error(`This places a REAL phone call to ${phone}. Re-run with --yes once the recipient has agreed to the test.`);
  process.exit(2);
}

const boot = await fetch(`${base}/api/dental/bootstrap`);
const cookie = boot.headers.get('set-cookie')?.split(';')[0];
const config = await boot.json();
if (!boot.ok || !cookie) throw new Error(config.error ?? 'Could not reach the app. Is pnpm dev running?');
if (config.mode !== 'phone') throw new Error(`Phone mode is not ready: ${config.configuration?.missing?.join(', ') || 'set the TWILIO_* values in .env.local'}.`);
if (!config.toolsEnabled) console.warn('AGENT_TOOL_SERVER_URL is missing or invalid. The agent will place a general reminder without calendar tools.');

const headers = { cookie, origin: base, 'content-type': 'application/json' };
const scheduledAt = minutes ? new Date(Math.ceil((Date.now() + minutes * 60_000) / 60_000) * 60_000).toISOString() : null;
const created = await fetch(`${base}/api/dental/campaigns`, { method: 'POST', headers, body: JSON.stringify({ requestId: randomUUID(), contacts: [{ phone }], scheduledAt, confirmed: true }) });
const { campaign, error } = await created.json();
if (!created.ok) throw new Error(error);
console.log(`Campaign ${campaign.status}${scheduledAt ? ` for ${scheduledAt}` : ''}. Following status; press Ctrl+C to stop watching (the call continues).`);

const events = await fetch(`${base}/api/dental/events`, { headers: { cookie } });
const decoder = new TextDecoder();
const seen = new Set();
let buffer = '';
for await (const chunk of events.body) {
  buffer += decoder.decode(chunk, { stream: true });
  let end;
  while ((end = buffer.indexOf('\n\n')) >= 0) {
    const block = buffer.slice(0, end); buffer = buffer.slice(end + 2);
    const data = block.split('\n').find(line => line.startsWith('data: '));
    if (!data) continue;
    const snapshot = JSON.parse(data.slice(6));
    const current = snapshot.campaigns.find(item => item.id === campaign.id);
    for (const visit of snapshot.visits.filter(item => config.toolsEnabled && item.channel === 'phone')) {
      if (!seen.has(visit.id)) { seen.add(visit.id); console.log(`Answer as ${visit.patient.name}, born ${visit.patient.dateOfBirth}. Appointment: ${visit.appointment.visit}, ${visit.appointment.when}.`); }
      for (const event of visit.events) {
        const key = `${visit.id}:${event.at}:${event.tool}`;
        if (!seen.has(key)) { seen.add(key); console.log(`  ${new Date(event.at).toLocaleTimeString()} ${event.tool}: ${event.detail}`); }
      }
    }
    const status = current?.contacts.map(contact => [contact.phone, contact.status, contact.connection].filter(Boolean).join(' ')).join(', ');
    if (status && !seen.has(status)) { seen.add(status); console.log(`Call: ${status}`); }
    if (current && ['completed', 'canceled', 'failed'].includes(current.status)) { console.log(`Campaign ${current.status}. ${current.message ?? ''}`); process.exit(0); }
  }
}
