"use client";

import { useState } from "react";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Video,
} from "lucide-react";
import { Star } from "../brand";

const week = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const dates = ["Jun 8 – 12", "Jun 15 – 19", "Jun 22 – 26"];
const events = [
  [0, 0, "Standup", "mint"],
  [0, 2, "Design review", "lilac"],
  [0, 4, "Lunch", "sand"],
  [1, 1, "1:1 with Mia", "peach"],
  [1, 3, "Focus time", "blue"],
  [2, 0, "Planning", "blue"],
  [2, 3, "Research", "mint"],
  [3, 0, "Coffee chat", "sand"],
  [3, 2, "Hiring call", "peach"],
  [4, 1, "Team retro", "lilac"],
  [4, 4, "Wrap-up", "mint"],
] as const;
const options = [
  [2, 1],
  [3, 3],
  [4, 2],
];
export function Schedule() {
  const [index, change] = useState(1);
  const [choice, choose] = useState(0);
  const [confirmed, set] = useState(false);
  const [day, hour] = options[choice];
  const first = 8 + 7 * index;
  const time = (hour: number) =>
    ((9 + hour - 1) % 12) + 1 + ":00 " + (hour < 3 ? "AM" : "PM");
  const label = week[day] + ", Jun " + (first + day);
  function shift(direction: number) {
    change(index + direction);
    set(false);
  }
  return (
    <section
      id="preview"
      className="schedule-frame"
      aria-label="Interactive example calendar"
    >
      <div className="schedule">
        <div className="week">
          <div className="week-bar">
            <CalendarDays size={20} />
            <strong>{dates[index]}, 2026</strong>
            <button
              aria-label="Previous sample week"
              disabled={index === 0}
              onClick={() => shift(-1)}
            >
              <ChevronLeft size={15} />
            </button>
            <button
              aria-label="Next sample week"
              disabled={index === 2}
              onClick={() => shift(1)}
            >
              <ChevronRight size={15} />
            </button>
            <span>Week view</span>
          </div>
          <div className="week-grid">
            <small className="zone">IST</small>
            {week.map((d, i) => (
              <div className="weekday" data-on={i === day} key={d}>
                {d}
                <b>{first + i}</b>
              </div>
            ))}
            {[0, 1, 2, 3, 4].map((h) => (
              <small key={h} style={{ gridRow: h + 2, gridColumn: 1 }}>
                {time(h).replace(":00", "")}
              </small>
            ))}
            {events.map(([d, h, title, color]) => (
              <div
                className={"block-event " + color}
                key={title}
                style={{ gridRow: h + 2, gridColumn: d + 2 }}
              >
                {title}
                <span>{time(h)}</span>
              </div>
            ))}
            <div
              key={choice + "-" + confirmed}
              className={"block-event suggested " + (confirmed ? "locked" : "")}
              style={{ gridRow: hour + 2, gridColumn: day + 2 }}
            >
              {confirmed ? "✓ " : "✦ "}Team sync<span>{time(hour)}</span>
            </div>
          </div>
        </div>
        <div className="preview-chat">
          <div className="row">
            <Star />
            <strong>Assistant</strong>
            <small>Preview</small>
          </div>
          <p className="ask">Find 30 minutes for a team sync this week.</p>
          <div aria-live="polite">
            <p>
              {confirmed
                ? "Your example meeting is booked. No real invites were sent."
                : "I found three openings for everyone."}
            </p>
            {!confirmed && (
              <div className="choices">
                {options.map(([d, h], i) => (
                  <button
                    key={d}
                    aria-pressed={choice === i}
                    onClick={() => choose(i)}
                  >
                    {week[d]} {time(h).replace(":00 ", "").toLowerCase()}
                  </button>
                ))}
              </div>
            )}
            <div className="small-invite">
              <div className="row">
                <b>Team sync</b>
                <span className="avatars">
                  <em>JL</em>
                  <em>AK</em>
                  <em>MS</em>
                </span>
              </div>
              <p>
                {label} · {time(hour)} IST · 30 min
              </p>
              <div className="row">
                <Video size={15} />
                Google Meet
              </div>
            </div>
            <button className="primary" onClick={() => set(!confirmed)}>
              {confirmed ? <RefreshCw size={16} /> : <Check size={16} />}
              {confirmed ? "Reset example" : "Approve example"}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
