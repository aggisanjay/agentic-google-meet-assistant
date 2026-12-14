import { apiFetch } from "./api";

export type Slot = { startIso: string; endIso: string };
export type Meeting = {
  id: string;
  title: string;
  start: string;
  end: string;
  htmlLink?: string;
  meetLink?: string;
};
export type Slots = { slots: Slot[]; unknown: string[]; timezone: string };
export type Action = {
  id: string;
  status:
    | "pending"
    | "queued"
    | "running"
    | "completed"
    | "failed"
    | "rejected"
    | "expired";
  payload: {
    kind: "create" | "move" | "cancel" | "email";
    title?: string;
    subject?: string;
    body?: string;
    originalStart?: string;
    originalEnd?: string;
    unknown?: string[];
    startIso?: string;
    endIso?: string;
    attendeeEmails?: string[];
    to?: string[];
    addGoogleMeet?: boolean;
    description?: string;
    sendAt?: string;
  };
  created_at: string;
  run_at: string;
  approved_at?: string;
  expires_at: string;
  started_at?: string;
  finished_at?: string;
  outcome?: {
    error?: string;
    htmlLink?: string;
    meetLink?: string;
    messageId?: string;
  };
};
export const active = (a: Action) =>
  ["pending", "queued", "running"].includes(a.status);
export function datetime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
export function time(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}
export function dateInput(date: Date) {
  return new Date(+date - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
export function message(e: unknown) {
  return e instanceof Error ? e.message : "Please try again.";
}
export const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export function request<T>(token: string, path: string, body?: unknown) {
  return apiFetch<T>("/api/assistant/" + path, {
    token,
    method: body ? "POST" : "GET",
    body,
  });
}
