"use client";
import { useState, type FormEvent } from "react";
import { ArrowRight, CalendarDays, Check, Mail, Video } from "lucide-react";
import {
  dateInput,
  datetime,
  message,
  request,
  time,
  zone,
  type Action,
  type Slot,
  type Slots,
} from "@/lib/assistant";

function addresses(value: string) {
  return value
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}
const kinds = {
  email: "Gmail message",
  create: "Calendar invitation",
  move: "Reschedule meeting",
  cancel: "Cancel meeting",
};

export function DraftForm({
  email,
  token,
  onDraft,
}: {
  email: boolean;
  token: string;
  onDraft: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<Slots>();
  const [selected, pick] = useState<Slot>();
  const [meet, toggle] = useState(true);
  const [guests, invite] = useState("");
  const [date, setDate] = useState(() => dateInput(new Date()));
  const [minutes, setMinutes] = useState(30);
  function reset() {
    setResults(undefined);
    pick(undefined);
    setError("");
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const fields = new FormData(e.currentTarget);
    const title = String(fields.get("title")).trim(),
      body = String(fields.get("body")).trim();
    const sendAt = String(fields.get("sendAt") || "");
    const attendeeEmails = addresses(guests);
    setError("");
    setBusy(true);
    try {
      if (!email && !selected) {
        const start = new Date(date + "T00:00"),
          end = new Date(start);
        end.setDate(end.getDate() + 1);
        const data = await request<Slots>(token, "slots", {
          startIso: start.toISOString(),
          endIso: end.toISOString(),
          timezone: zone(),
          durationMinutes: minutes,
          attendeeEmails,
        });
        setResults(data);
        return;
      }
      await request(
        token,
        "actions",
        email
          ? {
              kind: "email",
              subject: title,
              body,
              to: attendeeEmails,
              sendAt: sendAt ? new Date(sendAt).toISOString() : undefined,
            }
          : {
              kind: "create",
              title,
              description: body,
              addGoogleMeet: meet,
              attendeeEmails,
              ...selected,
            },
      );
      onDraft();
    } catch (err) {
      setError(message(err));
      if (!email) {
        pick(undefined);
        setResults(undefined);
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="draft" onSubmit={submit}>
      <h2>{email ? "Write a follow-up" : "Plan a meeting"}</h2>
      <p>
        {email
          ? "This uses Gmail send permission. You’ll review the email before it goes out."
          : "Check weekday availability from 9 AM to 5 PM in " + zone() + "."}
      </p>
      <fieldset disabled={busy}>
        <label>
          {email ? "Subject" : "Meeting title"}
          <input
            name="title"
            placeholder={email ? "Next steps" : "e.g. Product planning"}
            maxLength={180}
            required
          />
        </label>
        <label>
          {email ? "To" : "Guests · optional"}
          <input
            type="text"
            placeholder="alex@example.com, sam@example.com"
            value={guests}
            onChange={(e) => {
              invite(e.target.value);
              reset();
            }}
            required={email}
          />
        </label>
        {!email && (
          <div className="two">
            <label>
              Date
              <input
                type="date"
                value={date}
                min={dateInput(new Date())}
                onChange={(e) => {
                  setDate(e.target.value);
                  reset();
                }}
                required
              />
            </label>
            <label>
              Duration
              <select
                value={minutes}
                onChange={(e) => {
                  setMinutes(Number(e.target.value));
                  reset();
                }}
              >
                {[15, 30, 45, 60, 90, 120].map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <label>
          {email ? "Message" : "Agenda · optional"}
          <textarea
            rows={email ? 6 : 3}
            name="body"
            placeholder={
              email
                ? "Thanks for your time today…"
                : "What should the team prepare?"
            }
            maxLength={email ? 10000 : 5000}
            required={email}
          />
        </label>
        {email ? (
          <label>
            Send later · optional ({zone()})
            <input type="datetime-local" name="sendAt" />
          </label>
        ) : (
          <label className="switch">
            <input
              type="checkbox"
              checked={meet}
              onChange={() => toggle(!meet)}
            />
            <Video size={17} /> Add a Google Meet link
          </label>
        )}
        {results && (
          <div aria-live="polite">
            {results.unknown.length > 0 && (
              <p className="notice">
                Availability unknown for {results.unknown.join(", ")}.
              </p>
            )}
            {results.slots.length ? (
              <>
                <h3>Choose an opening</h3>
                <div className="slots">
                  {results.slots.map((s) => (
                    <button
                      key={s.startIso}
                      type="button"
                      aria-pressed={s === selected}
                      onClick={() => pick(s)}
                    >
                      {time(s.startIso)}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="notice">
                No openings in working hours. Try another date or a shorter
                duration.
              </p>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="notice">
            {error}
          </p>
        )}
        <button disabled={busy || (!!results && !selected)} className="primary">
          {busy
            ? "Checking…"
            : email
              ? "Review email"
              : results
                ? "Review invitation"
                : "Find openings"}
          <ArrowRight size={16} />
        </button>
      </fieldset>
    </form>
  );
}
export function ActionCard({
  action: a,
  decide,
  busy,
}: {
  action: Action;
  decide: (id: string, decision: "approve" | "reject") => void;
  busy: boolean;
}) {
  const p = a.payload;
  const recipients = p.to || p.attendeeEmails || [];
  const send = p.kind === "email";
  const pending = a.status === "pending";
  return (
    <article className="review-card">
      <div className="row">
        {send ? <Mail size={17} /> : <CalendarDays size={17} />}
        {kinds[p.kind]}
        <b className={"status " + a.status}>{a.status}</b>
      </div>
      <h3>{p.title || p.subject}</h3>
      {p.originalStart && (
        <p>
          Original · {datetime(p.originalStart)} – {time(p.originalEnd!)}
        </p>
      )}
      {p.startIso && (
        <p>
          {datetime(p.startIso)} –{" "}
          {dateInput(new Date(p.startIso)) === dateInput(new Date(p.endIso!))
            ? time(p.endIso!)
            : datetime(p.endIso!)}{" "}
          ·{" "}
          {Math.round((Date.parse(p.endIso!) - Date.parse(p.startIso)) / 60000)}{" "}
          min
        </p>
      )}
      {send && (
        <p>
          {p.sendAt
            ? "Scheduled for " + datetime(p.sendAt)
            : "Send after approval"}
        </p>
      )}
      {recipients.length > 0 && (
        <p>
          <b>{send ? "To" : "Guests"}</b> · {recipients.join(", ")}
        </p>
      )}
      {p.kind === "create" && (
        <p>
          {p.addGoogleMeet !== false ? "With Google Meet" : "No video link"}
        </p>
      )}
      {(p.description || p.body) && (
        <div className="copy">{p.body || p.description}</div>
      )}
      {!!p.unknown?.length && (
        <p className="notice">
          Availability unverified for {p.unknown.join(", ")}. Approval still
          invites them.
        </p>
      )}
      {a.outcome?.error && (
        <p className="notice" role="alert">
          {a.outcome.error}
        </p>
      )}
      <div className="steps">
        {[
          [a.created_at, "Drafted"],
          [a.approved_at, "Approved"],
          [a.started_at, "Started"],
          [a.finished_at, a.status],
        ].map(
          ([d, s]) =>
            d && (
              <span key={s} title={datetime(d)}>
                {s} · {time(d)}
              </span>
            ),
        )}
      </div>
      {pending && (
        <p>
          Review by {time(a.expires_at)}
          {!send && recipients.length > 0 ? " · Guests will be notified" : ""}
        </p>
      )}
      <div className="row decisions">
        {pending && (
          <button
            disabled={busy}
            className="primary"
            onClick={() => decide(a.id, "approve")}
          >
            <Check size={16} />
            {send
              ? p.sendAt
                ? "Approve schedule"
                : "Approve & send"
              : p.kind === "cancel"
                ? "Confirm cancellation"
                : p.kind === "move"
                  ? "Approve move"
                  : "Approve booking"}
          </button>
        )}
        {(pending || a.status === "queued") && (
          <button
            disabled={busy}
            className="secondary"
            onClick={() => decide(a.id, "reject")}
          >
            {pending ? "Discard" : "Withdraw"}
          </button>
        )}
        {a.outcome?.htmlLink && (
          <a target="_blank" rel="noreferrer" href={a.outcome.htmlLink}>
            Open event ↗
          </a>
        )}
        {a.outcome?.meetLink && (
          <a target="_blank" rel="noreferrer" href={a.outcome.meetLink}>
            Join Meet ↗
          </a>
        )}
      </div>
    </article>
  );
}
