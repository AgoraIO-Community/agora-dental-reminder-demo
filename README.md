# Agora Dental Appointment Reminder Assistant Demo

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

> **Conversational AI v3:** this branch uses the Agora Conversational AI v3 API through `agora-agents` 3. The previous v2 Engine version stays on the [`v2` branch](https://github.com/AgoraIO-Community/agora-dental-reminder-demo/tree/v2).

Hear a fictional Boston dental appointment reminder and discuss attendance, cancellation or rescheduling intentions without changing clinic records.

**[Try the live demo →](https://agora-dental-reminder-demo.vercel.app/?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_live_demo_v1)**

**[Explore more voice AI demos on Agora Recipes →](https://recipes.agora.io/topics/popular-use-cases?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_topics_v1#recipes)**

[![Agora](https://img.shields.io/badge/Voice_AI-Agora-099DFD)](https://www.agora.io/en/products/conversational-ai-engine/)
[![Next.js](https://img.shields.io/badge/Next.js-black?logo=nextdotjs&logoColor=white)](https://nextjs.org/docs)
[![MIT License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

[Features](#features) · [Tech stack](#tech-stack) · [Run locally](#run-locally) · [Deploy to Vercel](#deploy-to-vercel) · [How it works](#how-it-works) · [Customize](#customize) · [FAQ](#faq) · [More](#more)

<a id="what-you-can-do"></a>
<a id="features"></a>

## Browser appointments and optional phone calls

One long-running Node server without Redis can use a Twilio SIP trunk to call up to five approved recipients. Phone mode also needs the server-only Agora Console RESTful API `AGORA_CUSTOMER_ID` and `AGORA_CUSTOMER_SECRET`, because number import and campaigns use HTTP Basic authentication. With `AGENT_TOOL_SERVER_URL` set to a valid public HTTPS origin, browser and phone calls share one tool set: each call gets a random patient and existing booking, verifies date of birth before sharing details, records attendance, reschedules or cancels after an explicit read-back, briefs a front desk hand-off and records wrong-person or voicemail outcomes. Browser voice below remains available without telephony. On Vercel, browser appointments require `REDIS_URL` for encrypted shared state. This deployment is browser-only. Cal.com is not connected. See [setup, architecture and limitations](docs/DENTAL-IMPLEMENTATION.md).

## Preview

![Pending reschedule on the fictional clinic calendar](.github/images/dental-desktop-review.png)

[Call start](.github/images/dental-desktop-call-start.png) · [Calendar and agent actions](.github/images/dental-desktop-calendar.png) · [Mobile review](.github/images/dental-mobile-review.png) · [Mobile recap](.github/images/dental-mobile-ended.png)

## Browser voice features

- Hear an exact fictional appointment date, time, clinic and address.
- Discuss attendance or a cancellation/rescheduling preference.
- Review arrival guidance and ask administrative questions.
- Confirm a change after the read-back when the demo calendar is enabled. Basic mode gives a verbal recap.
- **Feedback:** after a call, tell us how it went and what you want to build. If the demo is not your use case, choose **Don't see your use case?** under the start button. For a self-hosted demo, configure delivery in `lib/submit-feedback.ts` to collect responses.

## Tech Stack

- **Frontend:** Next.js, React, TypeScript.
- **Voice AI:** Agora Conversational AI, Agents SDK, RTC and RTM.
- **Models:** Deepgram STT, OpenAI LLM, MiniMax TTS.

<a id="quick-start"></a>
<a id="run-it"></a>
<a id="try-it"></a>
<a id="conversation"></a>

## Getting Started

### Create with npm

Use Node.js 24 to create a complete editable project:

```bash
npx agora-dental-reminder-demo@latest my-app
cd my-app
```

Then follow the installation and configuration steps below. The destination must be new or empty; the creator does not install dependencies or configure credentials. `@latest` uses the latest published version, which may differ from this repository. Maintainers: see [npm releases and Vercel automation](https://github.com/AgoraIO-Community/agora-dental-reminder-demo/blob/main/docs/npm-release.md).

### Run Locally

From a parent directory, sign in with the Agora CLI and run `agora init my-app --recipe agora-dental-reminder-demo`, then `cd my-app`. Use `--project <project-id>` to select an existing project. Keep the generated `.env.local` and complete the configuration below.

You need Node.js 24, pnpm 9.15.9, and an [Agora project](https://console.agora.io/) with Conversational AI and Signaling enabled.

**1. Install and configure**

If you skipped the CLI, clone this repository and open a terminal in its directory.

```bash
pnpm install --frozen-lockfile

if [ ! -f .env.local ]; then
  cp env.local.example .env.local
fi
```

The first local install records its start time in `.agora-demo-install-time`. pnpm writes it before dependency resolution. With `npm install`, the install script reads the npm process start time when available. Reinstalling preserves the original value.

Create or select a project in [Agora Console](https://console.agora.io/). Open **Manage credentials** and copy its **App ID** and **Primary certificate** into `.env.local` ([instructions](https://docs.agora.io/en/introduction/console-setup)):

For manual setup, create or select a project in [Agora Console](https://console.agora.io/). Open **Manage credentials** and copy its **App ID** and **Primary certificate** into `.env.local` ([instructions](https://docs.agora.io/en/introduction/console-setup)):

```dotenv
NEXT_PUBLIC_AGORA_APP_ID=your_agora_app_id
NEXT_AGORA_APP_CERTIFICATE=your_agora_app_certificate
```

You don’t need separate API keys for the default speech and language models. Put the App Certificate in `.env.local` and never expose it in browser code.

See [env.local.example](env.local.example) for the configuration template.

**2. Start the app**

```bash
pnpm run doctor
pnpm run dev
```

Open [http://localhost:3000](http://localhost:3000), choose **Start browser reminder**, and allow microphone access. Ask the assistant to summarize the conversation if needed, then click the hang-up button (**End session**).

Each session ends automatically after 10 minutes; choose Start again to continue.

<a id="deployment"></a>

### Deploy browser-only mode to Vercel

[![Import into Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FAgoraIO-Community%2Fagora-dental-reminder-demo&env=NEXT_PUBLIC_AGORA_APP_ID%2CNEXT_AGORA_APP_CERTIFICATE&envDescription=Agora%20App%20ID%20and%20App%20Certificate%20from%20Agora%20Console.%20Enable%20Conversational%20AI%20for%20the%20project.&envLink=https%3A%2F%2Fdocs.agora.io%2Fen%2Fintroduction%2Fconsole-setup&project-name=agora-dental-reminder-demo&repository-name=agora-dental-reminder-demo)

1. Click the button to clone this repository into your Git account and import it into Vercel.
2. Select **Next.js** and Node.js 24.
3. Add `NEXT_PUBLIC_AGORA_APP_ID` and `NEXT_AGORA_APP_CERTIFICATE` under **Environment Variables** for the basic reminder.
4. To enable the fictional appointment desk, set `AGENT_TOOL_SERVER_URL` to your public HTTPS origin and `REDIS_URL` to a server-only Redis endpoint with TLS, Lua and Pub/Sub. Deploy and check that `/api/dental/bootstrap` returns `toolsEnabled: true`.

The maintained Community demo uses GitHub Actions for production deployment after verification. README/documentation-only updates do not deploy; application, asset, dependency and build configuration changes on `main` do. See [maintainer deployment setup](https://github.com/AgoraIO-Community/agora-dental-reminder-demo/blob/main/docs/npm-release.md#production-website-deployment-with-github-actions) for credentials, path filters and manual deployment. The production workflow runs only in the Community repository.

## How It Works

1. Choose **Start browser reminder** and allow microphone access.
2. Try: “Please remind me of the dental appointment. I would like to discuss changing the time.”
3. Discuss attendance or a cancellation/rescheduling preference.
4. Confirm a change after the read-back when the demo calendar is enabled. Basic mode gives a verbal recap.

### Architecture

```mermaid
flowchart TB
  Browser[Browser voice workspace] <-->|Audio over RTC| Agent[Agora voice AI Agent]
  Agent -->|Transcript and events over RTM| Browser
  Browser -->|Start and stop requests| Server[Next.js server]
  Server -->|RTC and RTM tokens| Browser
  Server -->|Start and stop| Agent
  Reference[Bundled scenario reference] -->|Prompt context| Server
```

Next.js issues browser tokens and supplies the scenario instructions when starting the Agora Agent. Conversation behavior is prompt-driven; no live business system is connected. See [ARCHITECTURE.md](ARCHITECTURE.md) for details.

<a id="faq-and-limitations"></a>

## FAQ

### What should I say?

Please remind me of the dental appointment. I would like to discuss changing the time.

### What is available?

Hear an exact fictional appointment date, time, clinic and address. Discuss attendance or a cancellation/rescheduling preference. Review arrival guidance and ask administrative questions. Confirm a change after the read-back when the demo calendar is enabled. Basic mode gives a verbal recap.

### What remains simulated?

The basic reminder uses a fixed example on the next New York day. With tools enabled, use the fictional date of birth on screen to verify the visit. Confirmed changes affect only the demo calendar. Shared browser state expires after two hours.

### Why can’t I start a voice session?

Check browser microphone permission, the selected input device, and your Agora App ID, App Certificate, and Conversational AI access. Use localhost or HTTPS. Run `pnpm run doctor` for local configuration checks, then use the page’s error message to guide a retry.

### Can I save a copy of the conversation?

Yes. Open Inspector and select **Export session evidence** to download the current or latest call as JSON. Export it before starting another call or refreshing the page.

<a id="customize"></a>

### How do I make this demo more realistic?

Connect your own knowledge base and business services using [RAG](https://docs.agora.io/en/ai/build/custom-model-integration/custom-llm), [tool calling](https://docs.agora.io/en/ai/build/tools/custom-tools), or [MCP](https://docs.agora.io/en/ai/build/tools/mcp-tools). When adding tools, set `advancedFeatures.enable_tools` to `true` in [Agent setup](app/api/invite-agent/route.ts).

### How do I adapt this demo to my own use case?

Customize the agent’s prompt, business tools, and interface for your scenario.

## License and Attribution

Licensed under the [MIT License](LICENSE). Retain the [third-party notices](THIRD_PARTY_NOTICES.md).

## More

- **[Recipes](https://recipes.agora.io/):** Explore more Agora demos and integrations.
- **[Docs](https://docs.agora.io/en/ai):** Learn how to build and extend voice agents.
- **[Console](https://console.agora.io/):** Create projects and manage credentials and usage.

## Browser preview

For the shared browser deployment, add `?embed=true` to the iframe URL. HTTPS same-origin API requests use a separate HTTP-only, Secure, partitioned calendar cookie in this mode. Standalone sessions and dedicated phone deployments keep strict cookies. If the browser blocks embedded storage or calendar updates fail, open the demo in a new tab. Keep settings and outbound calls on a trusted host.

Use HTTPS and delegate microphone access with `allow="microphone"`. Start only after a user gesture and end the reminder before closing the preview. Navigation also requests a best-effort agent stop.
