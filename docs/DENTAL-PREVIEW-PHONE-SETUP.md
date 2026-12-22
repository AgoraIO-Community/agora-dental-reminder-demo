> **v3 GA update:** the app now uses the published `agora-agents` 3 package (no `agora-platform` alpha alias) for both the browser session and phone campaigns. The GA API base is `https://agents.api.agora.io/v1/projects/{appid}`, without the `/conversational-ai` prefix. Preview-era endpoint and field details below are kept as history; the code follows the GA contract (`max_call_duration_ms`, `end_call.on_voicemail`, `transfer_enabled` with `transfer` rules, `filler_words.enabled`). Numbers and campaigns require HTTP Basic authentication with `AGORA_CUSTOMER_ID` and `AGORA_CUSTOMER_SECRET`.

> **December 14 implementation update:** The current scope now includes Platform Preview campaigns (single phone or CSV of up to five unique numbers), BYO SIP settings, explicit recipient/time confirmation and a real browser voice fallback. This supersedes earlier no-campaign, mandatory OTP and fixed-allowlist proposals below. See [current implementation and limitations](DENTAL-IMPLEMENTATION.md). These historical planning details are not a claim that Cal.com is implemented.

# Dental phone setup — Agora Platform Preview and Twilio

Decision recorded December 14, 2026: use the upcoming Agora platform API referred to in discussion as v3, with Twilio Elastic SIP Trunking as the initial carrier recipe. This is a development plan, not a working phone integration.

## Version and endpoint

The public documentation currently labels this surface **Conversational AI Platform — Preview**. Its published base is `https://preview.ai.agora.io/conversational-ai/v1/projects/<appid>`. Do not invent a `/v3` HTTP path or confuse documentation version identifiers with endpoint versions. Revalidate against the account's actual preview release before implementation. [API overview](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform)

## Administrator setup

1. Obtain an active Twilio number supporting SIP trunking and associate it with an Elastic SIP Trunk.
2. Configure its termination hostname (for example, `example.pstn.twilio.com`).
3. Attach an IP ACL using the current Agora outbound SIP addresses for the number's country code. Refer to the official guide at setup time rather than hardcoding a copied list.
4. Match the imported SIP transport to Twilio Secure Trunking: TLS when enabled; TCP/UDP otherwise. Add a Credential List if using SIP username/password authentication; the guide lists it as optional for outbound.
5. Import the number into Agora and retain its returned `number_id`.

Inbound origination routing is unnecessary for this outbound-only demo. [Agora's Twilio SIP setup guide](https://docs.agora.io/en/ai/platform/studio/deploy/sip-trunk)

## Data the recipe needs

| Configuration | Where it belongs |
| --- | --- |
| Agora project and REST authentication; saved outbound agent ID | Server configuration |
| Twilio E.164 caller number; SIP hostname, transport/port and optional SIP credentials | Protected admin import form; secrets write-only |
| Imported Agora number ID | Server-side configuration/reference |
| Destination phone | Visitor form, bound to the permitted verification/call grant |
| Public HTTPS tool/event callback URLs | Server configuration; local HTTPS tunnel supported |
| Cal event type and permitted demo appointment mapping | Server calendar adapter |

Agora's number-import schema uses SIP connection details; Twilio Account SID/Auth Token are not fields in that request. Keep Twilio setup manual for the MVP rather than adding Twilio account administration APIs. If later automating provisioning or real SMS verification, document its separate Twilio credentials and permissions. SIP credentials are not interchangeable with Twilio REST credentials. [Number import reference](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/create-number)

## Runtime flow

Visitor requests one permitted call -> server starts an Agora saved-agent session with `transport.type=telephony`, imported `number_id` as `from`, and E.164 destination as `to` -> Agora places the call through Twilio -> the agent invokes authenticated appointment tools -> Cal.com results return to the model and the authorized browser.

A started/running session does not prove the phone was answered. Use lifecycle events to show actual call progress. Keep ring/call limits explicit and retain the same idempotency key on uncertain retries. [Outbound sessions](https://docs.agora.io/en/ai/platform/build/phone-calls/outbound-calls-campaigns), [Start-session reference](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/start-session)

## Keep the developer recipe small

- Retain simulated transport for development without paid calling; label it clearly.
- Keep SMS verification stubbed initially. A displayed test code must not authorize unrestricted public calls; restricted live mode uses approved test recipients.
- Real SMS delivery is a separate future adapter, not a prerequisite for local fixture tests.
- Keep the planned single-call UI and existing Cal tools. Do not add campaigns or Twilio provisioning workflows.
- The protected settings page configures an existing carrier number; it does not purchase one.
- Publish setup readiness for each dependency separately. Saved configuration is not successful phone routing.

## Remaining proof before real calls

Confirm preview account access and deployed schema, carrier routing/transport and allowed destinations, authenticated per-call tool context, signed lifecycle notifications, dedicated Cal booking ownership, and browser state delivery. Verify no-answer, voicemail and wrong-person behavior with an agreed test recipient. Confirm applicable carrier charges/account restrictions before public deployment. No number was purchased, imported or called while preparing this note.

Implementation milestones and authorization requirements remain in [the build plan](DENTAL-BUILD-PLAN.md) and [outbound requirements](DENTAL-OUTBOUND-REQUIREMENTS.md). Add environment variables only alongside the actual implementation; these proposed settings are not supported by today's conversation-only app.
