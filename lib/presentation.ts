import type { ScenarioPresentation } from '@/types/presentation';
export type { ScenarioPresentation } from '@/types/presentation';

export const presentation: ScenarioPresentation = {
  "id": "07-event-confirmation",
  "name": "Dental Appointment Reminder Assistant",
  "purpose": "Appointment reminder and response recap",
  "summary": "Hear a fictional dental appointment reminder and discuss attendance or a request to change it.",
  "featuresHeading": "In this conversation",
  "features": [
    {
      "icon": "calendarDays",
      "title": "Fictional dental appointment"
    },
    {
      "icon": "clock",
      "title": "Exact schedule & arrival guidance"
    },
    {
      "icon": "clipboardCheck",
      "title": "Attendance & change request recap"
    }
  ],
  "builtWith": [
    "Agora Conversational AI",
    "Agents SDK",
    "Next.js"
  ],
  "startLabel": "Start dental reminder",
  "boundaryShort": "Practice only. No clinic record, appointment, notification or calendar entry is changed.",
  "outcomes": [
    {
      "id": "helpful",
      "label": "The conversation helped"
    },
    {
      "id": "needs-guidance",
      "label": "I need more guidance"
    }
  ],
  "developer": {
    "sourceUrl": "https://github.com/AgoraIO-Community/agora-dental-reminder-demo",
    "runCommand": "pnpm install --frozen-lockfile\npnpm run doctor\npnpm run dev",
    "assistantPrompt": "Help me create and run the Dental Appointment Reminder Assistant using Agora CLI.\n\nCheck that Agora CLI is installed and ready. If installation or an upgrade is needed, ask before proceeding. Guide me through browser login when required.\n\nGet the recipe details:\nagora recipes show agora-dental-reminder-demo --json\n\nRead its implementation guide:\nhttps://raw.githubusercontent.com/AgoraIO-Community/agora-dental-reminder-demo/main/RECIPE.md\n\nReference source:\nhttps://github.com/AgoraIO-Community/agora-dental-reminder-demo\n\nBefore initialization, confirm which Agora project to use. Ask before creating a new Agora project.\n\nInitialize the app in a new or empty directory. Replace <confirmed-project-id> with the actual ID of the project confirmed above before running:\nagora init my-event-app --recipe agora-dental-reminder-demo --project <confirmed-project-id> --json\n\nLet the CLI configure the credentials. Never print the App Certificate in chat or expose it in browser code.\n\nFollow the returned nextSteps to install dependencies and start the app. Help diagnose and resolve any errors.\n\nProvide the local URL and guide me through microphone access. Help me test this request:\n\"Please remind me of the dental appointment. I may need to change the time.\"\n\nReport what was verified and what still needs testing. Follow the capabilities and limits in the implementation guide; do not claim external actions were completed without verification.",
    "docsUrl": "https://docs.agora.io/en/ai/build/build-server-client",
    "sdkUrl": "https://github.com/AgoraIO/agora-agents-ts",
    "consoleUrl": "https://console.agora.io/",
    "cliUrl": "https://github.com/AgoraIO/cli",
    "extensionPoints": [
      {
        "title": "Change the conversation",
        "path": "lib/agent-config.ts"
      },
      {
        "title": "Choose models and voice",
        "path": "lib/runtime-profile.ts"
      },
      {
        "title": "Adapt scenario UI copy",
        "path": "lib/presentation.ts"
      }
    ],
    "createCommand": "npx agora-dental-reminder-demo@latest my-event-app\ncd my-event-app",
    "testRequest": "Please remind me of the dental appointment. I may need to change the time."
  }
};

export function getScenarioPresentation(): ScenarioPresentation { return presentation; }
