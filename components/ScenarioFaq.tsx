'use client';

import { ChevronDown } from 'lucide-react';
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

const questions = [
  { question: 'Can it call my phone?', answer: 'The hosted demo uses browser audio. A dedicated single-server installation can call up to five approved numbers after you supply a Twilio SIP trunk and confirm the list and time.' },
  { question: 'Does it update a real calendar?', answer: 'No. Basic reminders are verbal. With the demo calendar enabled, Riley can update one fictional visit. Shared sessions expire after two hours. No real clinic record or Cal.com calendar changes.' },
  { question: 'Where are SIP settings stored?', answer: 'On a single-server installation, settings stay in server memory for your browser session or in server environment variables. They are never saved in browser storage. Restarting this demo loses local settings and tracking, but an accepted phone campaign may continue in Agora.' },
  {
    "question": "How long does a session last?",
    "answer": "Browser sessions end automatically after 10 minutes; phone calls have a five-minute limit. For browser sessions, choose Start again to continue."
  },
  {
    "question": "How do I start a conversation?",
    "answer": "Choose Start browser reminder and allow microphone access when asked. Speak in English and describe what you need. You can mute or end the conversation with the voice controls."
  },
  {
    "question": "What should I say?",
    "answer": "Please remind me of the dental appointment. I may need to change the time."
  },
  {
    "question": "Which appointment does it remind me about?",
    "answer": "With the demo calendar enabled, each conversation picks a random fictional patient and an existing booking in the next few business days at Agora Harbor Dental in Boston. The screen shows who you are playing, including the date of birth Riley asks for. Without it, the reminder is one fictional checkup on the following New York calendar day at 2 PM Eastern."
  },
  {
    "question": "Can I confirm, cancel or change the appointment?",
    "answer": "With the demo calendar enabled, verify the fictional date of birth first. You can confirm attendance or approve a cancellation after the read-back. To move your appointment, choose Move this visit, then Confirm new time on screen. Contact the front desk for a separate visit. Without the calendar, nothing is saved and a preferred time is only recapped."
  },
  {
    question: 'How do I enable the demo calendar?',
    answer: 'Set AGENT_TOOL_SERVER_URL to the public HTTPS origin of this server. A single Node server can keep visits in memory. Shared deployments, including Vercel, also need a working REDIS_URL and the server-side App Certificate. The server attaches the tools when it creates a visit.',
  },
  {
    "question": "What should I prepare?",
    "answer": "The example says to arrive ten minutes early and prepare questions for clinic staff. For fasting, medication, treatment-specific preparation, costs or insurance, ask the actual clinic. No patient identifiers are needed in this practice."
  },
  {
    "question": "Can I change what I said?",
    "answer": "Yes. Correct a request before confirming. A new booking request clears any pending proposal. Only a screen confirmation after the read-back can move the original visit. A separate booking request leaves the original time unchanged."
  },
  {
    "question": "What if my microphone does not work?",
    "answer": "Check microphone permission, your selected input device and mute status, then try Start browser reminder again."
  }
];

export function ScenarioFaq() {
  return (
    <DialogContent className="demo-inspector demo-faq-drawer">
      <DialogHeader className="demo-faq-heading">
        <DialogTitle>Frequently asked questions</DialogTitle>
        <DialogDescription>How to get started, what to ask, and what to expect.</DialogDescription>
      </DialogHeader>
      <div className="demo-faq-list">
        {questions.map(({ question, answer }) => (
          <details className="demo-faq-item" key={question}>
            <summary>
              <span>{question}</span>
              <ChevronDown className="demo-faq-chevron" size={16} aria-hidden="true" />
            </summary>
            <p>{answer}</p>
          </details>
        ))}
      </div>
    </DialogContent>
  );
}
