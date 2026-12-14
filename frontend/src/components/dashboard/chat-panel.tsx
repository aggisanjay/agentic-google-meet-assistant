"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUp,
  CalendarDays,
  Check,
  ChevronRight,
  Clock,
  Inbox,
  LogOut,
  Mail,
  Menu,
  MessagesSquare,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Brand, Star } from "@/components/brand";
import { Landscape } from "@/components/landscape";
import {
  connectCalendar,
  fetchCalendarConnection,
  refreshCalendarConnection,
} from "@/lib/connections";
import {
  deleteThread,
  listThreads,
  loadThread,
  streamAgentChat,
  type ThreadMessage,
  type ThreadSummary,
} from "@/lib/agent";
import {
  active,
  datetime,
  message,
  request,
  zone,
  type Action,
  type Meeting,
} from "@/lib/assistant";
import { MarkdownMessage } from "./markdown-message";
import { ActionCard, DraftForm } from "./drafts";
import { Voice } from "./voice";
import "./desk.css";

const tabs = ["Assistant", "Plan", "Email", "Review", "Agenda"] as const;
type Tab = (typeof tabs)[number];
const icons = [MessagesSquare, CalendarDays, Mail, Inbox, Clock];
const prompts = [
  "What’s on my calendar today?",
  "Find a time for my team next week",
  "Draft an agenda for my next meeting",
];
type Props = { sessionToken: string; name: string; onLogout: () => void };
export default function ChatPanel({
  sessionToken: token,
  name,
  onLogout,
}: Props) {
  const [tab, select] = useState<Tab>("Assistant");
  const [menu, showMenu] = useState(false);
  const [connected, connect] = useState<boolean>();
  const [working, setWorking] = useState(false);
  const [actions, setActions] = useState<Action[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>();
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [thread, setThread] = useState("");
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [trace, setTrace] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [agendaError, setAgendaError] = useState("");
  const [actionError, setActionError] = useState("");
  const [canReview, setCanReview] = useState(false);
  const [changing, setChanging] = useState(false);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(false);
  const stream = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const prompt = useRef<HTMLTextAreaElement>(null);
  const requestNo = useRef(0);
  const pending = actions.filter((a) => a.status === "pending");
  const open = actions.filter(active);
  const refreshThreads = useCallback(async () => {
    try {
      setThreads((await listThreads(token)).threads);
    } catch {
      setError("Conversation history is unavailable.");
    }
  }, [token]);
  const refreshAgenda = useCallback(async () => {
    try {
      setMeetings(
        (await request<{ meetings: Meeting[] }>(token, "agenda")).meetings,
      );
      setAgendaError("");
    } catch (e) {
      setAgendaError(message(e));
    }
  }, [token]);
  const refresh = useCallback(async () => {
    const n = ++requestNo.current;
    try {
      const data = await request<{ actions: Action[] }>(token, "actions");
      if (n === requestNo.current) {
        if (!Array.isArray(data.actions))
          throw new Error("Invalid action history");
        setCanReview(true);
        setActions(data.actions);
        setActionError("");
      }
    } catch (e) {
      if (n === requestNo.current) {
        setCanReview(false);
        setActionError(
          "Chat is paused until Review is available. Check the backend connection and refresh Review.",
        );
      }
    }
  }, [token]);
  const check = useCallback(
    async (force = false) => {
      setWorking(true);
      try {
        let status = (await fetchCalendarConnection(token)).status;
        if (status === "pending" || force) {
          await refreshCalendarConnection(token);
          status = (await fetchCalendarConnection(token)).status;
        }
        connect(status === "connected");
        if (status === "connected") void refreshAgenda();
        else setMeetings([]);
      } catch (e) {
        setError(message(e));
        connect(false);
      } finally {
        setWorking(false);
      }
    },
    [token, refreshAgenda],
  );
  useEffect(() => {
    void check();
    void refresh();
    void refreshThreads();
  }, [check, refresh, refreshThreads]);
  useEffect(() => () => stream.current?.abort(), []);
  const latest = actions.find((a) => a.status === "completed")?.id;
  const fast = actions.some(
    (a) =>
      a.status === "running" ||
      (a.status === "queued" &&
        Date.parse(a.run_at || "") <= Date.now() + 30000),
  );
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setInterval(tick, fast ? 2500 : 20000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh, fast]);
  useEffect(() => {
    if (latest && connected) void refreshAgenda();
  }, [latest, connected, refreshAgenda]);
  useEffect(() => {
    if (messages.length && tab === "Assistant")
      end.current?.scrollIntoView({ block: "nearest" });
  }, [messages, trace, tab]);
  function go(t: Tab) {
    select(t);
    setError("");
    showMenu(false);
    if (t === "Review") void refresh();
    if (t === "Agenda" && connected) void refreshAgenda();
  }
  function newChat() {
    if (running || loading) return;
    setThread("");
    setMessages([]);
    setTrace([]);
    setText("");
    go("Assistant");
  }
  async function resume(id: string) {
    if (running || loading) return;
    setLoading(true);
    go("Assistant");
    try {
      const result = await loadThread(token, id);
      setThread(id);
      setMessages(result.messages);
      setTrace([]);
      setText("");
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }
  async function remove(id: string) {
    if (
      !confirm(
        "Delete this conversation? Pending actions will remain in Review.",
      )
    )
      return;
    try {
      await deleteThread(token, id);
      if (id === thread) newChat();
      await refreshThreads();
    } catch (e) {
      setError(message(e));
    }
  }
  async function decide(id: string, decision: "approve" | "reject") {
    if (changing) return;
    setChanging(true);
    setError("");
    try {
      await request(token, "actions/" + id + "/" + decision, {});
    } catch (e) {
      setError(message(e));
    } finally {
      await refresh();
      setChanging(false);
    }
  }
  async function send() {
    const value = text.trim();
    if (!value || running || loading || !canReview) return;
    const threadId = thread || crypto.randomUUID(),
      id = crypto.randomUUID();
    setThread(threadId);
    setError("");
    setText("");
    setRunning(true);
    setTrace([]);
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", content: value },
      { id, role: "assistant", content: "" },
    ]);
    const controller = new AbortController();
    stream.current = controller;
    try {
      await streamAgentChat(
        token,
        { message: value, threadId },
        (event) => {
          if (controller.signal.aborted) return;
          if (event.type === "error") {
            setError(event.message || "Unable to finish the request.");
            return;
          }
          if (
            (event.type === "started" || event.type === "progress") &&
            event.message
          ) {
            setTrace((t) => [
              ...t,
              event
                .message!.replace(/^Executing /, "")
                .replace(/([a-z])([A-Z])/g, "$1 $2"),
            ]);
          }
          if (event.type === "token" || event.provenance || event.telemetry)
            setMessages((prev) =>
              prev.map((m) =>
                m.id === id
                  ? {
                      ...m,
                      content: m.content + (event.token || ""),
                      telemetry: event.telemetry || m.telemetry,
                      provenance: event.provenance
                        ? [...(m.provenance || []), event.provenance]
                        : m.provenance,
                    }
                  : m,
              ),
            );
        },
        controller.signal,
      );
    } catch (e) {
      if (!controller.signal.aborted) setError(message(e));
    } finally {
      if (controller.signal.aborted)
        setTrace((prev) => [
          ...prev,
          "Stopped display · check Review for drafts",
        ]);
      stream.current = null;
      setRunning(false);
      void refreshThreads();
      void refresh();
    }
  }
  const agenda = (
    <>
      <div className="row rail-title">
        Upcoming
        <button
          aria-label="Refresh calendar"
          onClick={() => check(true)}
          disabled={working}
        >
          <RefreshCw className={working ? "animate-spin" : ""} size={16} />
        </button>
      </div>
      {agendaError ? (
        <p className="notice">{agendaError}</p>
      ) : !connected ? (
        <p>
          {connected === false
            ? "Connect Google to see upcoming events."
            : "Checking connection…"}
        </p>
      ) : !meetings ? (
        <p>Loading your calendar…</p>
      ) : !meetings.length ? (
        <p>No upcoming meetings.</p>
      ) : (
        meetings.map((m, i) => (
          <a
            key={m.id}
            className={"event-row " + ["lilac", "mint", "peach", "blue"][i % 4]}
            href={m.htmlLink}
            target="_blank"
            rel="noreferrer"
          >
            <b>{m.title}</b>
            <span>
              {m.start?.length === 10
                ? m.start + " · All day"
                : m.start
                  ? datetime(m.start)
                  : "Time not set"}
            </span>
          </a>
        ))
      )}
    </>
  );
  return (
    <div className="desk">
      <Landscape />
      <header className="row">
        <button
          className="hamburger"
          aria-label="Open conversations"
          onClick={() => showMenu(true)}
        >
          <Menu size={22} />
        </button>
        <Brand />
        <span className="tz">{zone().replaceAll("_", " ")}</span>
        <button
          className={"google " + (connected ? "online" : "")}
          disabled={working}
          onClick={async () => {
            try {
              setWorking(true);
              await connectCalendar(token);
            } catch (e) {
              setWorking(false);
              setError(message(e));
            }
          }}
          title={connected ? "Reconnect Google" : "Connect Google"}
        >
          {connected ? <Check size={15} /> : <Plus size={15} />}
          {connected ? "Connected" : "Connect Google"}
        </button>
      </header>
      <div className="workspace">
        {menu && (
          <button
            className="scrim"
            aria-label="Close conversations"
            onClick={() => showMenu(false)}
          />
        )}
        <aside className={"history " + (menu ? "show" : "")}>
          <div className="row">
            <button
              className="secondary"
              onClick={newChat}
              disabled={running || loading}
            >
              <Plus size={17} />
              New chat
            </button>
            <button
              className="hamburger"
              aria-label="Close"
              onClick={() => showMenu(false)}
            >
              <X size={18} />
            </button>
          </div>
          <h3>Conversations</h3>
          <div className="thread-list">
            {!threads.length && <p>Your chats will appear here.</p>}
            {threads.map((t) => (
              <div className="row" key={t.id} data-active={thread === t.id}>
                <button
                  disabled={running || loading}
                  onClick={() => resume(t.id)}
                >
                  {t.title}
                </button>
                <button
                  disabled={running || loading}
                  aria-label={"Delete " + t.title}
                  onClick={() => remove(t.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
          <div className="row user">
            <span>{name.slice(0, 1).toUpperCase()}</span>
            <b>{name}</b>
            <button title="Sign out" aria-label="Sign out" onClick={onLogout}>
              <LogOut size={16} />
            </button>
          </div>
        </aside>
        <main className="desk-main">
          <nav aria-label="Workspace">
            {tabs.map((t, i) => {
              const Icon = icons[i];
              return (
                <button key={t} aria-pressed={tab === t} onClick={() => go(t)}>
                  <Icon size={16} />
                  {t}
                  {t === "Review" && pending.length > 0 && (
                    <b>{pending.length}</b>
                  )}
                </button>
              );
            })}
          </nav>
          {error && (
            <div role="alert" className="notice row">
              {error}
              <button onClick={() => setError("")} aria-label="Dismiss">
                <X size={14} />
              </button>
            </div>
          )}
          {actionError && <p className="notice">{actionError}</p>}
          {tab === "Assistant" ? (
            <>
              <div className="messages">
                {loading ? (
                  <p>Opening conversation…</p>
                ) : !messages.length ? (
                  <div className="welcome">
                    <Star />
                    <h1>What’s on your mind?</h1>
                    <p>Ask about your day or plan your next meeting.</p>
                    <div>
                      {prompts.map((s, i) => {
                        const Icon = [Clock, Users, CalendarDays][i];
                        return (
                          <button
                            key={s}
                            onClick={() => {
                              setText(s);
                              prompt.current?.focus();
                            }}
                          >
                            <Icon size={17} />
                            {s}
                            <ChevronRight size={15} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  messages.map(
                    (m) =>
                      m.content && (
                        <article key={m.id} className={"msg " + m.role}>
                          {m.role === "assistant" && <Star />}
                          <div>
                            <MarkdownMessage
                              content={m.content}
                              tone={m.role}
                            />
                            {m.telemetry || m.provenance?.length ? (
                              <details>
                                <summary>Sources and run details</summary>
                                {m.provenance?.map((p, i) => (
                                  <p key={i}>
                                    {p.evidenceSummary || p.toolName}
                                  </p>
                                ))}
                                {m.telemetry && (
                                  <p>
                                    {m.telemetry.model} ·{" "}
                                    {m.telemetry.totalDurationMs} ms ·{" "}
                                    {m.telemetry.outputTokens} output tokens
                                    (estimated)
                                  </p>
                                )}
                              </details>
                            ) : null}
                          </div>
                        </article>
                      ),
                  )
                )}
                {!!trace.length && (
                  <div className="steps" aria-live="polite">
                    {trace.map((v, i) => (
                      <span key={i}>{v}</span>
                    ))}
                  </div>
                )}
                {running && <p className="thinking">Working…</p>}
                <div ref={end} />
              </div>
              {pending.length > 0 && (
                <button
                  className="pending-link row"
                  onClick={() => go("Review")}
                >
                  {pending.length} awaiting approval <ArrowRight size={14} />
                </button>
              )}
              <div className="composer">
                <textarea
                  rows={2}
                  maxLength={5000}
                  aria-label="Message assistant"
                  ref={prompt}
                  placeholder="Ask about your calendar…"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                />
                <div className="row">
                  <Voice
                    disabled={running || loading}
                    onError={setError}
                    onText={(v) => setText((t) => (t + " " + v).trim())}
                  />
                  <button
                    className="send"
                    onClick={() =>
                      running ? stream.current?.abort() : void send()
                    }
                    disabled={
                      !running && (!canReview || !text.trim() || loading)
                    }
                    aria-label={running ? "Stop response" : "Send message"}
                  >
                    {running ? <Square size={15} /> : <ArrowUp size={19} />}
                  </button>
                </div>
              </div>
              <p className="hint">
                You approve every change before it happens.
              </p>
            </>
          ) : (
            <div className="tab-body" key={tab}>
              {tab === "Agenda" ? (
                agenda
              ) : tab === "Review" ? (
                <>
                  <div className="row rail-title">
                    Review & activity
                    <button
                      aria-label="Refresh actions"
                      onClick={() => refresh()}
                    >
                      <RefreshCw size={16} />
                    </button>
                  </div>
                  <p>
                    Times shown in {zone()}. Drafts expire after 30 minutes.
                  </p>
                  {!actions.length && !actionError && (
                    <div className="empty">
                      <Inbox size={36} />
                      <h3>All caught up</h3>
                      <p>
                        Your invitations, changes and emails will appear here.
                      </p>
                    </div>
                  )}
                  {actions.map((a) => (
                    <ActionCard
                      key={a.id}
                      action={a}
                      decide={decide}
                      busy={changing}
                    />
                  ))}
                </>
              ) : (
                <DraftForm
                  email={tab === "Email"}
                  token={token}
                  onDraft={() => go("Review")}
                />
              )}
            </div>
          )}
        </main>
        <aside className="agenda">
          <button className="queue" onClick={() => go("Review")}>
            <span className="row">
              <Inbox size={17} />
              Review <ChevronRight size={16} />
            </span>
            <b>{pending.length} pending</b>
            <span>{open.length - pending.length} approved or running</span>
          </button>
          {agenda}
        </aside>
      </div>
    </div>
  );
}
