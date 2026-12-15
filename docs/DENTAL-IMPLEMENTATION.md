# Dental outbound implementation

The default demo is an actual browser voice conversation through Agora RTC/RTM. No phone configuration or database is required. With BYO Twilio Elastic SIP Trunk configuration, the app creates a saved dental agent and an outbound campaign using the `agora-platform` npm alias for `agora-agents@3.0.0-alpha.4`. The existing Engine SDK remains separate for browser voice.

## Phone setup

1. Configure Agora App ID and App Certificate in `.env.local` (the existing browser credentials also authenticate Platform Preview).
2. Attach an active phone number to a Twilio Elastic SIP Trunk. Configure its termination hostname, Agora's documented outbound IP ACL and matching TLS/security settings. A SIP Credential List is optional. Account SID/Auth Token are not SIP credentials and are not needed by this adapter. Twilio/Agora phone usage is not free.
3. Set the `TWILIO_*` values in `env.local.example`, or open Settings and enter your own trunk details. UI settings are isolated to that browser by an HttpOnly cookie and remain in server memory; they are never stored in localStorage or returned as credentials. An optional trusted `AGORA_PLATFORM_NUMBER_ID` avoids importing an already registered number.
4. Enter one E.164 number, or upload/paste CSV with a `phone` header and optional `name`. Review and confirm the exact recipients and start time. These supplied numbers are the campaign's approved list. Five is a demo cap, not an Agora platform limit. All calls are sequential; later recipients start after the chosen time.
5. Choose Now or a whole-minute start within five minutes. The app sends UTC minute-resolution schedule fields, avoiding daylight-saving ambiguity.

A confirmed campaign places real calls. Settings save does not import a number or make a call. Public deployment using a shared operator-owned phone number requires a separate recipient-verification/abuse-control design; this build is for trusted operator deployments and BYO trunks.

## State and callbacks

Use one long-lived Node process. Cookie ownership, pending request records, imported-number handles, tool grants and listeners live in memory. No Redis is required. Multiple serverless instances are **not supported** by this memory store. Restart loses local recovery state while an already accepted provider campaign may continue: recover or cancel it in Agora Console. Do not blindly submit again after a restart or ambiguous response.

Configure Platform Preview webhooks for `1001` and `1201` at `/api/dental/webhooks` and set `AGORA_PLATFORM_WEBHOOK_SECRET`. HMAC-SHA256 validates the raw body before parsing. A unique saved agent name binds signed session events to the campaign; subsequent telephony events bind by session ID and expected caller/recipient. The browser receives scoped SSE updates, with no status polling loop. Out-of-order/duplicate events are handled; unknown events are not broadcast. A terminal call event triggers one aggregate provider refresh. Manual Check status reconciles uncertain creation using the unique campaign name and agent ID.

Running does not mean answered. Ended does not prove a connection. Cancel stops pending calls and may not end active ones. SDK writes have retries disabled, and the same browser request ID reuses its local result. Preview campaign idempotency semantics are not sufficient to promise exactly-once behavior.

## Appointment tools and boundaries

When `AGENT_TOOL_SERVER_URL` is a public HTTPS origin (for local development, an ngrok origin), browser and phone agents share one tool set from `lib/dental/tools.ts`, backed by the ephemeral fictional calendar in `lib/dental/calendar.ts`. The appointment handling mirrors the clinic demo (read-back, explicit confirmation, live on-screen state), with a generated calendar in place of Cal.com.

- **Calendar**: each browser conversation, and each phone campaign, gets ten business days of hourly slots (9 AM to 5 PM New York time, closed at noon), about 30% open and at least two open per day. Each call picks a random fictional patient (name and date of birth), dentist, visit type and confirmation status, and an existing booking in the next three business days. Contacts in one campaign share its calendar, so two patients cannot take the same opening.
- **Identity gate**: the prompt contains no appointment details. `getAppointment` and every change return `verification_required` until `verifyPatientIdentity` matches the date of birth. Two misses lock the visit; the model is told never to reveal the expected date.
- **Tools**: `verifyPatientIdentity`, `getAppointment`, `recordAttendance`, `findOpenings`, `prepareReschedule` (the `slotId` schema is an enum of real openings), `prepareCancellation`, `respondToReview` (confirm, decline, change or unclear), `transferToFrontDesk` (reason plus a staff briefing) and `reportCallOutcome` (completed, wrong person, voicemail, declined, call back later).
- **Confirmation**: `prepare*` tools return a `readBack` and `reviewId`; nothing changes until `respondToReview` confirms or the caller presses Confirm on screen. A repeated confirmation returns `already_decided`; a taken slot returns `slot_taken`. In a browser call, a choice made on screen is also sent to the agent as a short caller message over RTM (toolkit `chat`), so it acknowledges the new state instead of repeating the read-back. Phone calls have no screen path.
- **Wrong person and voicemail**: these outcomes block every detail-bearing tool for the rest of the call. Voicemail returns a detail-free callback message.
- **Hand-off**: `transferToFrontDesk` saves a briefing that the operator screen shows. With `DENTAL_FRONT_DESK_NUMBER` set, phone campaigns also set the Platform `call_policy.transfer` so the agent can transfer the live call. This is a briefed hand-off, not a consult-then-bridge warm transfer.
- **Phone call settings**: the greeting says it is an automated assistant. `voicemail.mode` is `continue` so the agent can leave the detail-free message, `end_call` covers user request, conversation complete, AI assistant and fax, filler phrases play after 1.5 seconds of tool wait, and the agent asks "Are you still there?" after 8 seconds of silence.
- **Credentials**: browser tools send the visit capability in an `X-Dental-Visit` header the model never sees. Platform variables do not expand in tool headers, so phone agents receive the capability as a private variable and copy it into tool arguments. Either way it only isolates fictional visits; it is not patient authentication.

State is ephemeral server memory: a restart discards calendars, visits and tool credentials. That is intended for this demo, but it needs one long-lived Node process; multiple serverless instances can route a tool call to an instance that never saw the visit. Without `AGENT_TOOL_SERVER_URL`, browser voice keeps the original conversation-only reminder and phone calls give a general reminder with no tools. No SMS, email, Cal.com write, real staff notification or clinic record integration is claimed.

To place one test call from the terminal against a running app, use `pnpm dental:call +14155550100 --yes [--in 2]`. It prints the fictional patient to role-play, call states and each agent action.

## Verification

`pnpm run verify:dental-scenarios` scripts confirm, reschedule, identity lockout with hand-off, wrong person, voicemail, shared-calendar conflict, screen confirmation and tool misuse across 25 random calendars. `pnpm run verify:dental` covers actual alpha SDK request serialization with mocked transport, contact/time limits, session ownership, stable request IDs, signed webhook binding and fixture confirmation revisions. Existing RTC token/lifecycle regression checks remain. Mocked checks do not prove phone routing, Preview tools, real speech or calendar integration. Run a live test only with explicitly authorized test recipients.

New resources (saved agents and imported numbers) remain in the Agora project; clean them up in Console after testing. A lost number-import response is an uncertain outcome, not permission to reuse a globally registered number belonging to a different browser.

Official references: [Platform start](https://docs.agora.io/en/ai/platform/get-started/start-stop-agent), [phone import](https://docs.agora.io/en/ai/platform/build/phone-calls/import-phone-numbers), [campaigns](https://docs.agora.io/en/ai/platform/build/phone-calls/outbound-calls-campaigns), [webhooks](https://docs.agora.io/en/ai/platform/build/handle-runtime-events/webhooks).
