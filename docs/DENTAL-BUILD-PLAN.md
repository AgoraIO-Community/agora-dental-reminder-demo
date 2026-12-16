> **December 14 implementation update:** The current scope now includes Platform Preview campaigns (single phone or CSV of up to five unique numbers), BYO SIP settings, explicit recipient/time confirmation and a real browser voice fallback. This supersedes earlier no-campaign, mandatory OTP and fixed-allowlist proposals below. See [current implementation and limitations](DENTAL-IMPLEMENTATION.md). These historical planning details are not a claim that Cal.com is implemented.

# Dental outbound reminder build plan

This is a proposed implementation plan. This documentation PR does not enable telephone calls, verification, calendar access or new tools. The current application remains a browser-based fictional reminder conversation. Implementation owner and delivery date are to be assigned.

Detailed contracts, provider references and limits: [Outbound requirements](DENTAL-OUTBOUND-REQUIREMENTS.md). Current runtime baseline: [recipe](../RECIPE.md), [architecture](../ARCHITECTURE.md) and [contributor instructions](../AGENTS.md).

## December 14 provider decision

Target Agora Platform Preview (the upcoming v3 surface discussed with the team) and use Twilio Elastic SIP Trunking for the initial carrier setup. Follow the [preview phone setup checklist](DENTAL-PREVIEW-PHONE-SETUP.md). The published preview REST base still contains `/v1`; use documented endpoints, not an inferred `/v3` path. Keep provisioning manual and SMS verification stubbed for fixture/restricted testing.

## Intended result

A visitor enters a phone number, completes a clearly labeled verification step and explicitly requests one call. An Agora Conversational AI Platform Preview agent calls from a configured carrier number, gives a dental appointment reminder, records attendance or changes a dedicated Cal.com demo appointment after confirmation. Structured tool results reach the model and the authorized browser.

The settings page lets an administrator import/configure an existing carrier-owned SIP number. It does not purchase numbers, and public visitors cannot register arbitrary caller IDs. No campaigns, scheduled batches, automatic redial, billing, clinical diagnosis or real patient intake are included.

## Delivery boundaries

1. **Simulated recipe:** stub text verification, mock call transport and isolated fictional appointments. Full tool/state/UI flow works without external side effects. Labels state that no text or telephone call was sent.
2. **Restricted live integration:** explicitly approved test recipients, a configured carrier number, authenticated tool context and mapped dedicated Cal bookings. This proves the actual telephone and calendar flow. Stub verification is not represented as phone ownership proof.
3. **Public real calling:** separate later gate requiring real SMS verification, shared limits and a defined appointment-linking policy. An arbitrary visitor cannot dial a real number by entering the displayed fixture code.

Unknown visitors receive isolated appointment fixtures or a no-linked-appointment state. They never gain access to one shared real booking. Phone possession authorizes calling that number; it does not establish ownership of an email-based Cal booking.

## Milestone 1 — provider and authorization spike

- Recheck official Platform Preview number, session, tool and webhook schemas referenced in the requirements. Platform Preview sessions are distinct from the Engine join flow currently used by this repository.
- Confirm project access, a saved agent, carrier SIP number/trunk and supported call limits. Use server-only Customer ID/Secret credentials for the documented telephony setup.
- Prove how each HTTP tool request carries authenticated per-call context. Session variables are documented in prompt/message fields; do not assume interpolation in tool headers/body or automatic session identity. Evaluate a documented per-session capability or ephemeral session with fixed headers if supported.
- Bind browser session, verification grant, call request, provider session, synthetic patient and exact permitted Cal booking/event type. Never use a global current-caller record or model-supplied ownership.
- Select administrator authentication and the server-to-browser event adapter. RTM subscriptions must be separately scoped; telephone transport does not automatically provide a browser RTC session.

**Gate:** record the supported request examples, context-authentication mechanism and account dependencies. Until tool context binding is proven, permit only isolated fixtures, not Cal writes. Fixture implementation can proceed while provider access is unavailable.

## Milestone 2 — shared state and stub verification

Implement the application routes from the requirements for requesting/verifying a code, starting/stopping a reminder call and reading its authorized snapshot. Use distinct stub and real verification grant types. Bind each one-use grant to normalized E.164 destination, browser session, expiry and call scope; editing the number invalidates it.

Use the existing storage abstraction or a small replaceable store for challenges, grants, call requests, appointment bindings, attendance, confirmations and idempotency records. One persistent local process can use memory with clearly documented restart loss. Multi-instance/serverless deployment requires shared atomic storage such as Redis. Do not use browser localStorage as authorization or appointment truth.

Apply the proposed cooldown, attempt, concurrency and daily limits from the requirements on the server. Preserve unresolved operation records long enough to reconcile; browser closure or reset cannot remove call caps or permit duplicate dialing. Repeated requests use the same request/idempotency key.

**Gate:** deterministic tests cover expired/reused grants, edited destinations, attempts/cooldowns, cross-session access, duplicate requests and fail-closed mode combinations. Stub grants cannot reach unrestricted real transport.

## Milestone 3 — outbound transport and phone settings

Create separate mock and Platform adapters behind the same start/stop/status contract. The real adapter uses a saved agent ID and imported number ID with the documented telephony transport. Keep unknown outcomes explicit; a timeout does not prove a call was never created. Platform duplicate-key conflict is not a replayed response, so reconcile the original request instead of generating a new key.

Build protected settings to list/import/update caller numbers, agent selection and readiness. SIP credentials are write-only and server-side. Preserve required nested fields when replacing a complete SIP-trunk object. Leave inbound routing outside this recipe. A successful import is configuration evidence, not proof that a call can route.

Process signed Platform lifecycle webhooks using raw-body signature verification, event deduplication and monotonic state handling. Keep session state separate from telephone state: session running does not mean answered. Support ringing, answered, no-answer, ended and unknown outcomes without guessing. Stop remains pending until confirmed; enforce server/provider limits even if the browser disappears.

**Gate:** mocked event sequences, signature rejection, duplicate/out-of-order delivery, uncertain start, stop races and wrong caller-number access pass. Real routing evidence belongs to the restricted live gate, not this mock gate.

## Milestone 4 — appointment tools and Cal adapter

Implement `GetReminderAppointment`, `RecordAttendance`, `FindAppointmentSlots`, `PrepareAppointmentChange`, `ConfirmAppointmentChange`, `RequestStaffCallback` and optional `GetReminderView` as described in the requirements. Alphanumeric tool names reflect the reviewed Platform naming rules.

Resolve ownership from the authenticated context. Attendance records are application state, not a Cal cancellation or approval. A simulated staff callback record must not claim that staff received a message. Return minimal structured results with stable codes and revisions to both model and browser.

Use Clinic's reviewed Cal integration as a reference for scoped identity, fresh availability, confirmation and uncertain-result reconciliation. Pin endpoint-specific API versions. Re-read the bound booking, prepare a versioned change and obtain explicit confirmation before rescheduling/canceling. Never override calendar conflicts or expose organizer-wide bookings. Calendar webhooks are unnecessary for this scope; refresh Cal on relevant tool calls.

**Gate:** fixtures prove attendance, rescheduling, cancellation, stale slots, wrong ownership, expired confirmation and uncertain mutation recovery. Approved live testing must use a dedicated mapped demo appointment and recipient; no automatic booking/email creation during setup.

## Milestone 5 — public call experience

Build direct entry with destination → code → Call me → call status → appointment/slots → result. Keep the fictional clinic identity visible, avoid automatic microphone access and show inline errors. Separate attendance, calendar outcome and call outcome on the final view.

Use short agent turns: confirm intended recipient before details, ask one question, offer two or three slots and speak time ranges using “to.” Wrong-person/refusal ends disclosure; voicemail ends without appointment details. Do not present the greeting's yes/no answer as identity verification.

Phone audio travels through the telephone. Show a status indicator rather than pretending an animation is measured live audio. Add captions only if a supported live transcript path is demonstrated; processed-session transcript events are insufficient. Browser slot clicks save a proposal; the agent retrieves it before asking for confirmation unless a supported context-input path is proven. A click must not silently authorize a spoken calendar mutation.

Publish server-committed state to the authorized browser, preferably through RTM; recover via authenticated snapshot on connection/reconnection. Ignore stale revisions and retain safe state on notification failure. No transcript parsing should create attendance or appointment changes.

**Gate:** desktop/mobile screenshots, keyboard interaction, startup/retry, no-answer, wrong recipient, end-call, lost-event recovery and mixed slot selection pass. Real telephone speech and tool execution require separate evidence.

## Milestone 6 — configuration, documentation and release evidence

Update env examples only when the corresponding code exists. The requirements list proposed Platform credentials, agent/number IDs, callback origin, webhook/tool secrets, transport/verification modes, approved numbers, Cal credentials/event type and optional Redis URL. Keep exact names aligned across code and docs; never include working secrets or telephone numbers.

Update README translations, RECIPE, ARCHITECTURE, AGENTS and FAQ together when runtime behavior changes. Until then, preserve their current conversation-only claims. Explain simulated versus restricted live setup, carrier costs/dependencies, dedicated calendar setup, number import, callback configuration and how to substitute verification/calendar adapters.

Run repository verification plus targeted mocked authorization/state/provider tests. Separate results into automated checks, rendered UI, restricted real phone flow, actual model/tool results and Cal/RTM evidence. Do not claim that a build or HTTP 200 establishes telephone or calendar success.

## Release acceptance

- The simulated recipe cannot place arbitrary real calls or send texts.
- Restricted live mode only reaches explicitly approved test recipients and mapped bookings.
- Each tool request is securely bound to its call; unrelated callers cannot read/change another appointment.
- Phone proof alone cannot open a guessed Cal booking.
- Duplicate starts, stop races and repeated mutations preserve one logical operation.
- Wrong person and voicemail receive no appointment disclosure; no-answer is not marked answered.
- Fresh slots, confirmation and provider results govern all calendar changes.
- Server result reaches both model and UI; call ended is never treated as appointment updated.
- Number settings are admin-only; secrets remain server-side.
- Public real calling stays unavailable until real verification and appointment-linking policy pass their separate gate.

## Open assignments

Assign the implementation owner, SIP carrier/test number, Platform account access and admin-auth implementation. Resolve per-call tool authentication before real Cal writes. A real SMS provider and arbitrary visitor appointment-linking policy are later public-launch decisions, not dependencies for the simulated recipe.
