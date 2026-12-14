"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  ArrowRight,
  CalendarDays,
  Mail,
  Mic,
  Plus,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Brand } from "@/components/brand";
import { Landscape } from "@/components/landscape";
import { Schedule } from "@/components/landing/schedule";

const World = dynamic(
  () => import("@/components/landing/time-globe").then((m) => m.TimeGlobe),
  { ssr: false },
);
const questions = [
  [
    "Can it book a meeting without me?",
    "Every invitation, time change, cancellation and email waits for your approval. A draft expires after 30 minutes. You can also withdraw a queued message before delivery starts.",
  ],
  [
    "What happens when a guest’s calendar is private?",
    "The assistant labels anyone whose availability it cannot verify. You can still decide whether to invite them. It checks the time again before booking.",
  ],
  [
    "Do I need to connect Gmail?",
    "Google Calendar handles invitations and Meet links. Sending a separate follow-up uses Gmail and requires additional permission.",
  ],
  [
    "Can I dictate my request?",
    "If your browser supports speech recognition, select the microphone in Assistant. Review the transcript and edit it before sending.",
  ],
];
export default function LandingPage() {
  return (
    <main className="home">
      <div className="vista">
        <Landscape />
        <header className="top row">
          <Brand />
          <nav className="row">
            <a href="#preview">How it works</a>
            <a href="#features">Features</a>
            <a href="#time">Time zones</a>
            <a href="#faq">FAQ</a>
          </nav>
          <Link className="ink" href="/sign-in">
            Sign in <ArrowRight size={16} />
          </Link>
        </header>
        <div className="hero-copy">
          <div className="tagline">
            <Sparkles size={16} /> AI executive assistant
          </div>
          <h1>
            Your calendar,
            <br />
            <i>in good hands.</i>
          </h1>
          <p>
            Find time for your team, draft agendas and send invites.
            <br className="wide" /> Your assistant handles the details. You give
            the go-ahead.
          </p>
          <div className="row hero-actions">
            <Link className="primary" href="/sign-in">
              Get started <ArrowRight size={18} />
            </Link>
            <a className="secondary" href="#preview">
              <CalendarDays size={18} /> Try the calendar
            </a>
          </div>
        </div>
        <Schedule />
      </div>
      <section className="features" id="features">
        <div className="tagline">How it works</div>
        <h2>
          From a quick ask to a <i>clear plan.</i>
        </h2>
        <div>
          {[
            [
              Mic,
              "Ask in your own words",
              "Type or dictate a request. Tell your assistant who to invite and what you need to decide.",
            ],
            [
              CalendarDays,
              "Find a shared opening",
              "Compare available calendars and choose a time. See exactly whose availability is still unknown.",
            ],
            [
              ShieldCheck,
              "Review the invitation",
              "Check the time, guests, agenda and Meet option. Only your approval puts the booking in motion.",
            ],
            [
              Mail,
              "Follow up later",
              "Prepare a separate Gmail message and schedule it for later. Track its status in your review history.",
            ],
          ].map(([Icon, title, body], i) => {
            const Mark = Icon as typeof Mic;
            return (
              <article key={i}>
                <span>
                  <Mark size={24} />
                </span>
                <h3>{String(title)}</h3>
                <p>{String(body)}</p>
              </article>
            );
          })}
        </div>
      </section>
      <div className="world">
        <World />
      </div>
      <section className="faq" id="faq">
        <h2>
          Before you <i>start.</i>
        </h2>
        <div>
          {questions.map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <Plus size={20} />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
      <footer className="row">
        <Brand />
        <Link className="primary" href="/sign-in">
          Open assistant <ArrowRight size={16} />
        </Link>
      </footer>
    </main>
  );
}
