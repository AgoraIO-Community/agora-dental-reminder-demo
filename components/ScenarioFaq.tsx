'use client';

import { ChevronDown } from 'lucide-react';
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

const questions = [
  { question: 'Can it call my phone?', answer: 'Yes, after you supply your own Twilio SIP trunk, enter one number or up to five CSV recipients, and explicitly confirm the list and time. Without telephony configuration, Start dental reminder opens a real browser voice conversation.' },
  { question: 'Does it update a real calendar?', answer: 'No. When the demo calendar is enabled, Riley can confirm, move or cancel your appointment on a fictional clinic calendar that exists only for this call. No real clinic record or Cal.com calendar changes.' },
  { question: 'Where are SIP settings stored?', answer: 'Only in server memory for your browser session, or in server environment variables. They are never saved in browser storage. Restarting this demo loses local settings and tracking, but an accepted phone campaign may continue in Agora.' },
  {
    "question": "How long does a session last?",
    "answer": "Browser sessions end automatically after 10 minutes; phone calls have a five-minute limit. For browser sessions, choose Start again to continue."
  },
  {
    "question": "How do I start a conversation?",
    "answer": "Choose Start dental reminder and allow microphone access when asked. Speak in English and describe what you need. You can mute or end the conversation with the voice controls."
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
    "answer": "With the demo calendar enabled, yes: after you verify your date of birth, Riley reads back any change and makes it only after you say yes, or after you press Confirm on screen. You can also ask for a person; Riley briefs a simulated front desk. Without the calendar, nothing is saved and a preferred time is only recapped."
  },
  {
    "question": "What should I prepare?",
    "answer": "The example says to arrive ten minutes early and prepare questions for clinic staff. For fasting, medication, treatment-specific preparation, costs or insurance, ask the actual clinic. No patient identifiers are needed in this practice."
  },
  {
    "question": "Can I change what I said?",
    "answer": "Yes. Correct a detail, ask for clarification or request a verbal recap. This demo keeps details only within the current conversation."
  },
  {
    "question": "What if my microphone does not work?",
    "answer": "Check microphone permission, your selected input device and mute status, then try Start dental reminder again."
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
