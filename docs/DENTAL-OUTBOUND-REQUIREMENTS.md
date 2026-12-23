> **v3 GA update:** the app now uses the published `agora-agents` 3 package (no `agora-platform` alpha alias) for both the browser session and phone campaigns. The GA API base is `https://agents.api.agora.io/v1/projects/{appid}`, without the `/conversational-ai` prefix. Preview-era endpoint and field details below are kept as history; the code follows the GA contract (`max_call_duration_ms`, `end_call.on_voicemail`, `transfer_enabled` with `transfer` rules, `filler_words.enabled`).

> **December 14 implementation update:** The current scope now includes Platform Preview campaigns (single phone or CSV of up to five unique numbers), BYO SIP settings, explicit recipient/time confirmation and a real browser voice fallback. This supersedes earlier no-campaign, mandatory OTP and fixed-allowlist proposals below. See [current implementation and limitations](DENTAL-IMPLEMENTATION.md). These historical planning details are not a claim that Cal.com is implemented.

# Dental Appointment Reminder — outbound recipe requirements

Scope: proposed implementation requirements, not a completed integration. Implementation owner: to be assigned. Initial source/API review: December 10, 2026. Preview/Twilio setup rechecked December 14, 2026; see [phone setup](DENTAL-PREVIEW-PHONE-SETUP.md).

Execution milestones: [Dental build plan](DENTAL-BUILD-PLAN.md). Current application behavior remains the conversation-only workflow described in the repository README.

## Outcome and current baseline

Turn the browser role-play into a developer recipe for an appointment reminder delivered by phone: request a call, verify the destination, receive the reminder, confirm attendance or change/cancel the appointment, and see the actual result on the page. Cal.com supplies calendar state; Agora Conversational AI Platform Preview supplies the outbound telephone session. Calendar actions execute on the server as agent tools and return structured results to the model.

Reviewed upstream `agora-dental-reminder-demo` main `6104ca3a3bb3298a373a69a108370a90e3cbfc3d`. `lib/agent-tools.ts` returns an empty array. `lib/agent-config.ts` explicitly describes a browser-started fictional reminder with no dialer, lookup, calendar writes or saved attendance. Its dynamically dated Boston appointment is useful fixture material, but the current demo does not perform the proposed workflow. Update the current conversation-only README/AGENTS/recipe boundaries alongside implementation; do not quietly make their promises inaccurate.

## Verified provider capabilities

The current official **Platform Preview** surface is distinct from the existing demos’ Engine `/join` API. Use `https://preview.ai.agora.io/conversational-ai/v1/projects/{appid}` as the provider base. The official authentication guide recommends Customer ID/Customer Secret Basic authentication for telephony-only apps; these stay server-side. Token authentication also exists, but an existing Engine token flow is not proof of Platform compatibility. [Platform authentication](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/authentication)

| Capability | Documented provider operation | Recipe implication |
| --- | --- | --- |
| Register a caller number | `POST /numbers` with carrier-owned E.164 number and `sip_trunk` | Import an existing number; this does **not** buy a number. Carrier SIP service is a separate dependency. |
| Inspect/configure numbers | `GET /numbers`, `GET /numbers/{number_id}`, `PATCH /numbers/{number_id}` | Admin settings can show and configure imported numbers. Recheck update schema when implementing. |
| Start one outbound call | `POST /sessions`, saved `agent_id`, `transport.type: telephony`, `transport.from: number_id`, `transport.to: E.164` | `from` is the imported resource UUID, not a free-form caller ID. |
| Stop a call | `POST /sessions/{agent_session_id}/stop`, no body | Stop is asynchronous; confirm the final state. |
| Observe calls | Signed webhooks: event `1201` telephony state; event `1001` session state | Session RUNNING is not evidence that someone answered. |
| Execute business tools | Saved agent `pipeline.llm.tools`, synchronous HTTP execution | Model calls server handlers; custom LLM is not required for these HTTP tools. |

Sources: [import guide](https://docs.agora.io/en/ai/platform/build/phone-calls/import-phone-numbers), [number API](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/create-number), [outbound guide](https://docs.agora.io/en/ai/platform/build/phone-calls/outbound-calls-campaigns), [start](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/start-session), [stop](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/stop-session), [events](https://docs.agora.io/en/ai/platform/reference/event-types), [tools](https://docs.agora.io/en/ai/platform/studio/build/custom-tools).

For MVP use a single explicitly requested call, not scheduled campaigns. Do not introduce a scheduler, patient batch upload or automatic redial.

## Public experience

1. Direct landing page: “Dental Appointment Reminder,” a short fictional-clinic explanation, phone field with country code, clear statement that pressing the action requests a call now, and an inline **Send code** action. No automatic microphone permission or call on load.
2. Code entry: mask the destination, show expiration/resend feedback and an edit-number action. Editing the number invalidates the previous challenge and grant. In the initial version label this **Simulated text verification — no SMS sent** and expose a fixture code only in that simulated experience.
3. Call-ready state: **Call me** initiates one server request. Display the configured caller number so the visitor recognizes it, masked destination, and a disabled repeat action while starting/ringing/connected.
4. Call view: simple status and visualizer, appointment card only after the call’s identity step, and contextual views for attendance, alternate dates/slots and result. Phone audio comes through the telephone; the browser does not need to join or publish RTC media. An animated indicator must not pretend to be a live audio waveform without actual audio-level evidence.
5. Voice: brief demo greeting, confirm the intended recipient before disclosing appointment details, give the appointment in one short turn, then ask whether they can attend. On a wrong-person response, stop disclosure and end. On refusal, stop. Voicemail should end without leaving appointment details.
6. Rescheduling: ask a day/window, offer at most two or three options on the telephone and show available slots on the page. Say “nine to eleven,” not a dash. Repeat the selected date, time and timezone, request explicit confirmation, then call the mutation tool. Only announce success after the result.
7. Browser slot clicks select a proposal through the same backend state model; they must not silently confirm a telephone mutation or impersonate a spoken turn. Until a supported cross-channel input path is proven, clicks may prepare a visible selection and the agent must retrieve it with a tool before confirming with the recipient.
8. End state shows separately: call outcome, attendance response, calendar outcome, and any simulated staff follow-up. “Call ended” never means “appointment updated.” Keep an accessible end-call action and useful failed/no-answer/retry feedback.

Use the shared agent-ui source/theme, single-column mobile layout and visible scenario identity. Full-turn captions may be offered only if live telephone transcript delivery is verified; event `1002` is a processed-session transcript event, not proof of streaming captions. Do not block the core phone demo on captions.

## Verification and appointment authorization

**The stub SMS gate must not unlock arbitrary real outbound calls.** Default the shipped demo to simulated verification plus mock call transport. A restricted live development setting may dial only server-configured, previously approved test numbers; label it restricted testing, not verified public access. A public real-call mode requires a real SMS verification adapter and successful server-side possession proof first.

Phone proof authorizes a call to that destination. It does not establish ownership of an appointment associated with an email address. MVP live Cal.com actions use an admin-established mapping of an approved test phone to a synthetic patient, verified attendee email, exact dedicated demo booking UID and event type. Validate this binding again before every read/write. Do not let a public visitor enter a guessed name, arbitrary email or booking UID to search the organizer’s calendar. A yes/no greeting alone is not identity verification.

Unknown public visitors receive their own isolated fictional appointment and mock calendar actions, or a clear “no linked demo appointment” state. They must never share write access to one global Cal booking. Expanding to arbitrary visitor-owned real appointments requires a separately designed verified email/booking-link flow. Do not automatically create appointments or send Cal emails just because someone requests a demo call.

The browser cookie, phone verification grant, call request, provider session, synthetic patient and permitted booking must be explicitly bound on the server. Browser observation rights are scoped to that request; possession of a provider session ID is insufficient. If the browser closes, the phone session and server limits still work. Reload restores only that visitor’s permitted status.

## Agent tool contracts — proposed application interface

These names and schemas are proposed recipe contracts, not Agora or Cal endpoints. Use alphanumeric names: current Platform tool names do not permit underscores. No patient identity, destination or booking ownership is trusted from model arguments; resolve those from the authenticated call context.

| Tool | Arguments | Result and effect |
| --- | --- | --- |
| `GetReminderAppointment` | none | Minimal authorized appointment: opaque reference, type, local date/time/timezone, location and current state. Locked until recipient/context checks pass. |
| `RecordAttendance` | `response: attending / notAttending / undecided` | Persist a demo attendance response and return its record/version. Does not cancel or change a Cal booking. |
| `FindAppointmentSlots` | day or bounded date range, preferred window, timezone | Query configured Cal event availability; return slot IDs plus short spoken windows. Fixture adapter uses deterministic slots. |
| `PrepareAppointmentChange` | action `reschedule / cancel`, selected slot ID if applicable | Re-read current appointment; return a proposed change, exact readback and short-lived confirmation ID bound to its version. |
| `ConfirmAppointmentChange` | confirmation ID and explicit confirmed intent | Validate context, fresh state, confirmation and idempotency; call Cal once; return confirmed/failed/uncertain outcome and authoritative new state. |
| `RequestStaffCallback` | administrative reason | Persist a clearly simulated staff task; return receipt shown in UI. Do not claim a real staff member was notified. |
| `GetReminderView` | none | Optional recovery tool for current browser-selected proposal and latest server state; never infer mutations from a transcript. |

All responses share `ok`, stable `code`, `requestId`, `stateVersion`, minimal `data`, and a short non-scripted `spokenSummary` where useful. Store results before publishing UI events. Return structured results to the model and send the same sanitized state to the authorized browser. No client transcript parser, localStorage “save” action or scripted speak call substitutes for the tool result.

**Required integration spike before calendar writes:** prove how the Platform HTTP request securely identifies this call. The docs verify HTTP tool headers/body and session variables, but do not establish that session variables automatically expand in tool headers/body or that a trustworthy session identifier is automatically added. Do not invent that mapping. Use a documented/proven per-session signed capability or request identity, ideally outside model-visible arguments. If necessary evaluate an ephemeral session with fixed per-session tool headers against the official schema. Until context binding is proven, permit only isolated fixtures and no Cal writes. Never use a single global “current caller.” The [Create agent schema](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/create-agent) explicitly documents variable expansion in instructions/messages/greeting/LLM failure and silence content; it does not list tool headers/body. Session `labels` are documented for notification payloads, not tool authentication. [Start session schema](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/start-session)

## Calendar and persistence

Use the merged Clinic adapter as a reference for authorization, freshness, confirmation and uncertain-result handling, not for Platform telephony lifecycle: `lib/cal-provider.ts`, `lib/clinic-cal.ts`, `lib/clinic-identity.ts`, `lib/clinic-store.ts` in [Clinic main at the reviewed commit](https://github.com/AgoraIO-Community/agora-clinic-appointment-assistant-demo/tree/bde2d96d687abd5d19689bda98e166fd574f26bc).

Cal operations: get the bound booking, get available slots, reschedule and cancel. Use a dedicated demo event type and calendar. The official [slots](https://cal.com/docs/api-reference/v2/slots/get-available-time-slots-for-an-event-type), [reschedule](https://cal.com/docs/api-reference/v2/bookings/reschedule-a-booking) and [cancel](https://cal.com/docs/api-reference/v2/bookings/cancel-a-booking) APIs support those operations. Pin and test endpoint-specific `cal-api-version` headers; do not assume one version fits all endpoints. Do not enable conflict/booking-limit overrides. Revalidate returned attendee, event type and booking ownership; sanitize provider payloads before the model/UI sees them.

Attendance confirmation is a recipe-side administrative record, not Cal’s approval of a pending booking. Keep it separate from appointment status. If Cal changes while the call is active, query fresh data at the next relevant tool call; calendar webhooks are not required for this MVP. On ambiguous network failure, reconcile before retrying a write and say the result is unconfirmed meanwhile.

A small server store holds request grants, appointment bindings, attendance, confirmation revisions, tool/dial idempotency and staff-task stubs. In-memory storage is acceptable for one explicitly documented long-running local instance with reset-on-restart behavior. Vercel/multiple instances need shared atomic storage, such as the Clinic Redis adapter; localStorage is only an optional display cache. Cal remains appointment truth. Do not persist more recipient data than needed, and expire short-lived call/verification context.

## Proposed app API and limits

These routes belong to the recipe; they are not provider APIs.

| Route | Purpose |
| --- | --- |
| `POST /api/phone-verifications` | Normalize phone, create challenge, enforce resend/attempt limits; mock sends nothing. |
| `POST /api/phone-verifications/{id}/verify` | Validate code and issue short-lived, one-use, destination/browser-bound call grant. Mock grant has a different type and cannot reach real transport. |
| `POST /api/reminder-calls` | Consume allowed grant atomically; resolve approved caller number and patient context; create one outbound session using an idempotency key. |
| `GET /api/reminder-calls/{id}` | Authorized sanitized snapshot/reconnect; not a broad patient lookup. |
| `POST /api/reminder-calls/{id}/stop` | Authorized cancellation/hangup request; show pending until confirmed. |
| `POST /api/dental-tools/{tool}` | Authenticated Platform tool callback with bound call context. |
| `POST /api/webhooks/agora-platform` | Verify raw-body signature; persist/deduplicate call lifecycle events. |
| `GET/POST/PATCH /api/admin/phone-numbers` | Authenticated administrative import/configuration; no public caller-ID registration. |

Proposed defaults: one concurrent call per destination/browser, 60-second resend/call cooldown, five code attempts per challenge, five-minute grant lifetime, three call requests per destination per day, and a configured project-wide daily cap. Set ring limit to 30 seconds, answered-call limit to five minutes and session maximum to six minutes; enable hangup on user request, voicemail and automated assistant. Enforce caps server-side, not with only a disabled button. Developers can change explicit settings; do not omit provider limits accidentally.

Send provider `Idempotency-Key` for session creation. A duplicate returns `409 IdempotencyKeyConflict`, not the original response; retain the same key and reconcile via session listing, never generate a new key after an uncertain timeout. Browser retries must reuse the app request. Tool mutation retries also reuse stable operation IDs.

Use signed lifecycle webhooks to avoid inventing call state. Verify `Agora-Signature-V2` HMAC-SHA256 over raw bytes, deduplicate `noticeId`, handle out-of-order events, and acknowledge promptly. Event `1201` has starting/calling/ringing/answered/transferred/ended; event `1001` tracks the session separately. Unknown hangup reasons remain unknown. Publish authenticated app-state changes via RTM or another server-to-browser event adapter; an RTM subscription is not automatically the telephone session. Cal queries need not poll or inject model turns. [Webhook guide](https://docs.agora.io/en/ai/platform/build/handle-runtime-events/webhooks)

## Admin phone settings and configuration

Protect Settings with administrator authentication and server authorization. Show imported caller numbers, description, SIP hostname/transport, configured agent and readiness. Import form accepts the existing carrier number, SIP hostname/port/transport and write-only SIP credentials. Persist the returned `number_id`; never display secrets after save or put them in localStorage. A PATCH replaces `sip_trunk` as a whole: preserve required auth and allowed IP values deliberately instead of accidentally clearing them. [Update number schema](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/update-number) Default inbound routing off for this outbound recipe. The API permits configuring inbound separately, but that is outside MVP. Import success proves configuration was saved, not that carrier routing works; show an explicit restricted test-call readiness check.

No promise of free telephone numbers or SMS: a SIP carrier number/trunk and later a real verification sender are external dependencies. Twilio Elastic SIP Trunking is selected for the initial recipe; see the phone setup checklist. Do not conflate SMS support with SIP support.

Proposed server-only settings (new names must be documented identically in `env.local.example`, README, RECIPE and AGENTS):

- `AGORA_APP_ID`, `AGORA_CUSTOMER_KEY`, `AGORA_CUSTOMER_SECRET`: Platform project and REST credentials. Keep the existing public browser App ID only if retaining a browser RTC path.
- `AGORA_PLATFORM_AGENT_ID`, `AGORA_OUTBOUND_NUMBER_ID`: saved outbound agent and imported caller-number resource.
- `AGENT_TOOL_SERVER_URL`: public HTTPS app/tool origin, including an ngrok origin for local callbacks; start/status/tools may share this deployment.
- `AGORA_PLATFORM_WEBHOOK_SECRET`, `DENTAL_TOOL_AUTH_SECRET`: distinct webhook verification and tool endpoint authentication secrets. Per-call context binding is additionally required.
- `DENTAL_CALL_TRANSPORT=mock|agora`, `PHONE_VERIFICATION_MODE=stub|provider`: explicit fail-closed combination rules. `stub + agora` requires authenticated restricted-test operation and approved destinations; never a public bypass.
- `DENTAL_APPROVED_TEST_NUMBERS`: restricted development allowlist, not public proof of possession.
- `CAL_API_KEY`, `CAL_EVENT_TYPE_ID`: primary live calendar adapter. Fixtures are an isolated testing adapter, not a second live booking source.
- `REDIS_URL`: shared transient state on serverless deployment; optional for documented single-process local mode.
- Admin/session authentication configuration and real SMS adapter credentials: select implementation before live public mode; do not invent provider variable names now.

## Delivery phases and acceptance

**Phase 1 — reviewable recipe:** mock outbound adapter, unmistakable stub code UI, deterministic per-visitor appointment fixture, full tool handlers, attendance/callback records, responsive call/appointment/slot views, failure states and admin settings scaffold. No external side effects. Publish clearly as simulated outbound workflow.

**Phase 2 — restricted live proof:** register an existing carrier number through protected settings; configure Platform saved agent/tools; prove callback context binding; validate with approved test numbers and dedicated mapped Cal bookings. Confirm ring/answer/end events, real tool results, calendar reschedule/cancel and browser updates. No automatic test bookings/emails. Live tests need an explicitly agreed fixture and recipient.

**Phase 3 — public real calling:** real SMS ownership verification, shared state and caps, audited grant/context separation, and a decision on unknown visitors’ appointment fixtures versus verified personal appointment linkage. Only after this may arbitrary visitors request real calls to their verified number.

Acceptance must cover: stub grants cannot dial; edited/expired/reused codes fail; duplicate clicks/timeouts create at most one call; unrelated sessions cannot read/update each other; phone proof cannot open a guessed Cal appointment; wrong person/voicemail receive no details; no-answer is not marked answered; cancel/end race and duplicate/out-of-order webhook work; stale/unavailable slots fail cleanly; mutation success reaches both model and UI; uncertain writes do not repeat; browser close does not remove call caps; no credentials appear in browser bundle, logs or examples; number import stays admin-only; mobile has no start overlay; copy distinguishes simulated attendance/staff tasks from real Cal changes.

Run existing `pnpm run verify` plus targeted mocked API/state tests. Real call, audio, tools and RTM acceptance are separate evidence; a build or HTTP 200 does not prove them. Keep localized READMEs and adopted UI attribution aligned.

Open decisions: implementation owner; Twilio number/trunk and Platform Preview account access; real SMS adapter; admin-auth approach; secure Platform tool-to-call binding; exact live transcript/browser-event transport; public unknown-visitor appointment policy. These do not block Phase 1 requirements or fixture work, but the relevant live capability must not be claimed until demonstrated.
