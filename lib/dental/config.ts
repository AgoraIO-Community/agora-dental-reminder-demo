import { BrowserSession, DentalError, PhoneConfig } from './state';
import { dentalSnapshot } from './view';
import { toolOrigin } from './tools';
const E164 = /^\+[1-9]\d{7,14}$/;
export function validatePhone(phone: unknown): string { if (typeof phone !== 'string' || !E164.test(phone))
    throw new DentalError('Use an E.164 phone number, for example +14155550100.'); return phone; }
export function parseConfig(body: Record<string, unknown>): PhoneConfig {
    const number = validatePhone(body.number);
    const hostname = String(body.hostname ?? '').trim().toLowerCase();
    if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(hostname))
        throw new DentalError('Enter the SIP trunk hostname without a protocol or path.');
    const transport = body.transport || 'tls';
    if (!['tls', 'tcp', 'udp'].includes(String(transport)))
        throw new DentalError('Unsupported SIP transport.');
    const port = Number(body.port || (transport === 'tls' ? 5061 : 5060));
    if (!Number.isInteger(port) || port < 1 || port > 65535)
        throw new DentalError('Invalid SIP port.');
    const username = String(body.username ?? '').trim(), password = String(body.password ?? '');
    if (Boolean(username) !== Boolean(password))
        throw new DentalError('Supply both SIP username and password, or neither for IP ACL authentication.');
    if (username.length > 256 || password.length > 512)
        throw new DentalError('SIP credential is too long.');
    return { number, hostname, transport: transport as PhoneConfig['transport'], port, username: username || undefined, password: password || undefined };
}
export function configuration(s: BrowserSession) {
    const source = s.config ? 'session' : process.env.TWILIO_PHONE_NUMBER || process.env.TWILIO_SIP_TRUNK_HOSTNAME || process.env.AGORA_PLATFORM_NUMBER_ID ? 'environment' : 'none';
    let config = s.config, issue: string | undefined;
    if (source === 'environment')
        try {
            config = parseConfig({ number: process.env.TWILIO_PHONE_NUMBER, hostname: process.env.TWILIO_SIP_TRUNK_HOSTNAME, transport: process.env.TWILIO_SIP_TRANSPORT, port: process.env.TWILIO_SIP_PORT, username: process.env.TWILIO_SIP_USERNAME, password: process.env.TWILIO_SIP_PASSWORD });
            config.numberId = process.env.AGORA_PLATFORM_NUMBER_ID ?? s.importedNumberId;
        }
        catch (error) {
            issue = error instanceof Error ? error.message : 'Invalid configuration';
        }
    const missing: string[] = [];
    if (source !== 'none') {
        if (process.env.AGENT_TOOL_SERVER_URL?.trim() && !toolOrigin())
            missing.push('Set AGENT_TOOL_SERVER_URL to a public HTTPS origin or leave it blank for general reminders');
        if (issue)
            missing.push(issue);
        if (!process.env.NEXT_AGORA_APP_CERTIFICATE)
            missing.push('Agora App Certificate');
        if (!process.env.AGORA_CUSTOMER_ID?.trim() || !process.env.AGORA_CUSTOMER_SECRET?.trim())
            missing.push('Agora Customer ID and Customer Secret');
        if (!process.env.NEXT_PUBLIC_AGORA_APP_ID)
            missing.push('Agora App ID');
    }
    return { source, config, ready: source !== 'none' && missing.length === 0, missing };
}
export function bootstrap(s: BrowserSession) {
    const c = configuration(s);
    return {
        mode: c.source === 'none' ? 'browser' : c.ready ? 'phone' : 'incomplete',
        configuration: { source: c.source, ready: c.ready, missing: c.missing, callerNumber: c.config?.number },
        settingsEnabled: true, toolsEnabled: Boolean(toolOrigin()),
        frontDeskTransfer: Boolean(process.env.DENTAL_FRONT_DESK_NUMBER), ...dentalSnapshot(s),
    };
}
