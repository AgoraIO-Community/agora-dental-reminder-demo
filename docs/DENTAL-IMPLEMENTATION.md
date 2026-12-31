# Dental outbound implementation

The default demo is an actual browser voice conversation through Agora RTC/RTM. No phone configuration or database is required. With BYO Twilio Elastic SIP Trunk configuration, the app creates a saved dental agent and an outbound campaign using the `agora-platform` npm alias for `agora-agents@3.0.0-alpha.4`. The existing Engine SDK remains separate for browser voice.

## Browser appointments

The browser uses Agora RTC and RTM. No phone account is needed. Use the fictional name and date of birth shown on the appointment desk. Never provide a real patient's information.

| Deployment | Configuration | Result |
| --- | --- | --- |
| Browser reminder | Missing or invalid `AGENT_TOOL_SERVER_URL`, or Vercel without a valid `REDIS_URL` | Conversation only. No appointment tools. |
| One long-running Node server | Valid `AGENT_TOOL_SERVER_URL` and no `REDIS_URL` | In-memory fictional appointments. Optional BYO SIP. |
| Vercel or shared browser deployment | Valid `AGENT_TOOL_SERVER_URL` and `REDIS_URL` | Shared fictional appointments. Phone settings and campaign submission are unavailable here. |

1. Configure the Agora App ID and server-only App Certificate on every instance. Set `AGENT_TOOL_SERVER_URL` to this deployment's public HTTPS origin, without a path. Agora must be able to reach the tool URLs. Keep preview and production callbacks separate.
2. On Vercel set the server-only `REDIS_URL` to a Redis 6+ endpoint that supports Lua, `SET KEEPTTL` and Pub/Sub. Use TLS (`rediss://`) outside local development. Allow one additional subscriber connection per open appointment stream. The official deployment workflow supplies the production callback origin. A self-hosted deployment must supply its own.
3. With the same browser cookie, check `GET /api/dental/bootstrap` for `toolsEnabled: true` and `GET /api/dental/events` for an initial snapshot. A configured store that cannot be reached fails closed. Restoring the connection allows setup to be retried. Do not start a second session to retry an uncertain change.
4. Run `pnpm run check:redis` with a local `redis-server` executable. This starts its own loopback Redis and two Node workers. The Agora transport is intercepted. Use separate live voice acceptance for the hosted callback, speech recognition, spoken read-back and confirmed page result.

The shared store contains only browser visits, including the fictional calendar and brief hand-off summaries. A random HttpOnly cookie identifies the owner. A separate HMAC authenticates the callback for one visit. The server derives separate keys from the App Certificate, App ID and environment. It encrypts stored state using AES-256-GCM. Changing the certificate invalidates existing sessions. Each record expires after two hours, even across updates. Tool and screen mutations are limited to the ten-minute visit window. At most 20 visits are kept per session, reclaiming closed or expired visits first.

Concurrent tool and screen actions compare and replace the encrypted record atomically. A losing action reads the committed decision before returning. Pub/Sub carries only a change signal. The authorized SSE handler reads the current snapshot after subscribing and on reconnect. Lost updates disable screen confirmation until a fresh snapshot arrives. Redis stores no SIP credentials or phone campaigns.

## Phone setup

1. Configure Agora App ID and App Certificate in `.env.local` (the existing browser credentials also authenticate Platform Preview).
2. Attach an active phone number to a Twilio Elastic SIP Trunk. Configure its termination hostname, Agora's documented outbound IP ACL and matching TLS/security settings. A SIP Credential List is optional. Account SID/Auth Token are not SIP credentials and are not needed by this adapter. Twilio/Agora phone usage is not free.
3. Set the `TWILIO_*` values in `env.local.example`, or open Settings and enter your own trunk details. UI settings are isolated to that browser by an HttpOnly cookie and remain in server memory; they are never stored in localStorage or returned as credentials. An optional trusted `AGORA_PLATFORM_NUMBER_ID` avoids importing an already registered number.
4. Enter one E.164 number, or upload/paste CSV with a `phone` header and optional `name`. Review and confirm the exact recipients and start time. These supplied numbers are the campaign's approved list. Five is a demo cap, not an Agora platform limit. All calls are sequential; later recipients start after the chosen time.
5. Choose Now or a whole-minute start within five minutes. The app sends UTC minute-resolution schedule fields, avoiding daylight-saving ambiguity.

A confirmed campaign places real calls. Settings save does not import a number or make a call. Public deployment using a shared operator-owned phone number requires a separate recipient-verification/abuse-control design; this build is for trusted operator deployments and BYO trunks.

## State and callbacks

For phone campaigns, use one long-lived Node process outside Vercel with `REDIS_URL` unset. Cookie ownership, pending request records, imported-number handles, tool grants and listeners live in memory. No Redis is required. Multiple serverless instances are **not supported** by this memory store. Restart loses local recovery state while an already accepted provider campaign may continue: recover or cancel it in Agora Console. Do not blindly submit again after a restart or ambiguous response.

Configure Platform Preview webhooks for `1001` and `1201` at `/api/dental/webhooks` and set `AGORA_PLATFORM_WEBHOOK_SECRET`. HMAC-SHA256 validates the raw body before parsing. A unique saved agent name binds signed session events to the campaign; subsequent telephony events bind by session ID and expected caller/recipient. The browser receives scoped SSE updates, with no status polling loop. Out-of-order/duplicate events are handled; unknown events are not broadcast. A terminal call event triggers one aggregate provider refresh. Manual Check status reconciles uncertain creation using the unique campaign name and agent ID.

The contact list retains the connection result after a call ends. An answer event, transfer or positive connected duration indicates a connection. Explicit no-answer and voicemail reasons are displayed separately. A zero duration alone shows “Not connected”. Missing evidence shows “Unknown”. Late answer events can resolve an unknown result without restarting the call. Cancel stops pending calls and may not end active ones. SDK writes have retries disabled, and the same browser request ID reuses its local result. Preview campaign idempotency semantics are not sufficient to promise exactly-once behavior.

## Appointment tools and boundaries

When `AGENT_TOOL_SERVER_URL` is a public HTTPS origin (for local development, an ngrok origin), browser and phone agents share one tool set from `lib/dental/tools.ts`, backed by the ephemeral fictional calendar in `lib/dental/calendar.ts`. The appointment handling mirrors the clinic demo (read-back, explicit confirmation, live on-screen state), with a generated calendar in place of Cal.com.

- **Calendar**: each browser conversation, and each phone campaign, gets ten business days of hourly slots (9 AM to 5 PM New York time, closed at noon), about 30% open and at least two open per day. Each call picks a random fictional patient (name and date of birth), dentist, visit type and confirmation status, and an existing booking in the next three business days. Contacts in one campaign share its calendar, so two patients cannot take the same opening.
- **Identity gate**: the prompt contains no appointment details. `getAppointment` and every change return `verification_required` until `verifyPatientIdentity` matches the date of birth. Two misses lock the visit; the model is told never to reveal the expected date.
- **Tools**: `verifyPatientIdentity`, `getAppointment`, `recordAttendance`, `clarifyBooking`, `findOpenings`, `prepareReschedule` (the `slotId` schema covers clinic slots, with live availability checks at proposal and confirmation), `prepareCancellation`, `respondToReview` (confirm, decline, change or unclear), `transferToFrontDesk` (reason plus a staff briefing) and `reportCallOutcome` (completed, wrong person, voicemail, declined, call back later).
- **Booking scope** — Only the existing visit can change. `clarifyBooking` discards old proposals and asks whether to move or keep the visit. Separate visits require the front desk. Only the owning appointment desk can authorize a move at the current revision. The agent may then search and propose a time from the latest offers. If a phone caller has no access to the desk, refer them to the front desk and leave the booking in place.
- **Confirmation** — Both preparation tools return a `readBack` and `reviewId`. A move requires a separate **Confirm new time** action on screen for that review. A cancellation can still be confirmed by voice or on screen. A repeated confirmation returns `already_decided` and a taken slot returns `slot_taken`. Both return HTTP 409 on the screen route and suppress the agent message. A cancelled visit cannot be moved or release a slot claimed by another visit. In a browser call, a choice made on screen is also sent to the agent as a short caller message over RTM (toolkit `chat`), so it acknowledges the new state instead of repeating the read-back. Only browser calls send the screen decision over RTM.
- **Wrong person and voicemail**: reporting a final outcome or receiving a terminal telephony event closes the visit, discards pending reviews and blocks further tool and screen actions. Voicemail returns a detail-free callback message.
- **Hand-off**: `transferToFrontDesk` saves a briefing that the operator screen shows. With `DENTAL_FRONT_DESK_NUMBER` set, phone campaigns also set the Platform `call_policy.transfer` so the agent can transfer the live call. This is a briefed hand-off, not a consult-then-bridge warm transfer.
- **Phone call settings**: the greeting says it is an automated assistant. `voicemail.mode` is `continue` so the agent can leave the detail-free message, `end_call` covers user request, conversation complete, AI assistant and fax, filler phrases play after 1.5 seconds of tool wait, and the agent asks "Are you still there?" after 8 seconds of silence.
- **Credentials**: browser tools send the visit capability in an `X-Dental-Visit` header the model never sees. Platform variables do not expand in tool headers, so phone agents receive the capability as a private variable and copy it into tool arguments. Either way it only isolates fictional visits; it is not patient authentication.

In single-process mode, a restart discards calendars, visits and tool credentials. Browser deployments with Redis can serve callbacks on any instance. With a blank `AGENT_TOOL_SERVER_URL`, browser voice keeps the original conversation-only reminder and phone calls give a general reminder with no tools. A malformed origin falls back to browser conversation and blocks paid calls until corrected or cleared. This check validates URL format only. No SMS, email, Cal.com write, real staff notification or clinic record integration is claimed.

To place one test call from the terminal against a running app, use `pnpm dental:call +14155550100 --yes [--in 2]`. It prints the fictional patient to role-play, call states and each agent action.

## Verification

`pnpm run verify:dental-scenarios` scripts confirm, reschedule, identity lockout with hand-off, wrong person, voicemail, shared-calendar conflict, screen confirmation and tool misuse across 25 random calendars. `pnpm run verify:dental` covers actual alpha SDK request serialization with mocked transport, contact/time limits, session ownership, stable request IDs, signed webhook binding and fixture confirmation revisions. Existing RTC token/lifecycle regression checks remain. Mocked checks do not prove phone routing, Preview tools, real speech or calendar integration. Run a live test only with explicitly authorized test recipients.

New resources (saved agents and imported numbers) remain in the Agora project; clean them up in Console after testing. A lost number-import response is an uncertain outcome, not permission to reuse a globally registered number belonging to a different browser.

Official references: [Platform start](https://docs.agora.io/en/ai/platform/get-started/start-stop-agent), [phone import](https://docs.agora.io/en/ai/platform/build/phone-calls/import-phone-numbers), [campaigns](https://docs.agora.io/en/ai/platform/build/phone-calls/outbound-calls-campaigns), [webhooks](https://docs.agora.io/en/ai/platform/build/handle-runtime-events/webhooks).
