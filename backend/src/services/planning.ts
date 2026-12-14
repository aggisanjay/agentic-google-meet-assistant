import { z } from "zod";
import { calendarForUser } from "./calendar.service.js";
import { doIntervalsOverlap } from "../utils/timezone.js";

export class PlanningError extends Error {}

export const timestamp = z.string().datetime({ offset: true });
export const attendees = z.array(z.string().trim().email().max(254)).max(20);
export const windowSchema = z.object({
  startIso: timestamp,
  endIso: timestamp,
  attendeeEmails: attendees,
  durationMinutes: z.number().int().min(15).max(240),
  timezone: z.string().max(80),
});
export type WindowInput = z.infer<typeof windowSchema>;
type Interval = { start: string; end: string };
export type Busy = { blocks: Interval[]; unknown: string[] };

export function uniqueEmails(emails: string[]) {
  return [...new Set(emails.map((email) => email.toLowerCase()))];
}

// Never infer availability from a missing, redacted or malformed calendar.
export async function readBusy(
  user: string,
  range: Pick<WindowInput, "startIso" | "endIso" | "attendeeEmails">,
): Promise<Busy> {
  const google = await calendarForUser(user);
  const ids = ["primary", ...uniqueEmails(range.attendeeEmails)];
  const { data } = await google.freebusy.query({
    requestBody: {
      timeMin: range.startIso,
      timeMax: range.endIso,
      items: ids.map((id) => ({ id })),
    },
  });
  const blocks: Interval[] = [];
  const unknown: string[] = [];
  for (const id of ids) {
    const row = data.calendars?.[id];
    if (
      !row ||
      row.errors?.length ||
      !row.busy ||
      row.busy.some(
        (b) => !b.start || !b.end || !(Date.parse(b.start) < Date.parse(b.end)),
      )
    ) {
      if (id === "primary")
        throw new PlanningError(
          "Your availability could not be verified. Reconnect Google Calendar.",
        );
      unknown.push(id);
    } else {
      for (const block of row.busy)
        blocks.push({ start: block.start!, end: block.end! });
    }
  }
  return { blocks, unknown };
}

export function validateWindow(input: WindowInput, now: number) {
  const length = Date.parse(input.endIso) - Date.parse(input.startIso);
  if (length <= 0 || length > 31 * 86400000 || Date.parse(input.endIso) <= now)
    throw new PlanningError("Choose a future window of up to 31 days.");
  try {
    new Intl.DateTimeFormat("en", { timeZone: input.timezone });
  } catch {
    throw new PlanningError("Choose a valid time zone.");
  }
}

export function findSlots(input: WindowInput, busy: Busy, now = Date.now()) {
  validateWindow(input, now);
  const local = new Intl.DateTimeFormat("en-GB", {
    timeZone: input.timezone,
    weekday: "short",
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  });
  // Walk real instants so DST changes and fractional UTC offsets are respected.
  const step = 15 * 60000;
  const duration = input.durationMinutes * 60000;
  const first =
    Math.ceil(Math.max(now, Date.parse(input.startIso)) / step) * step;
  const slots: { startIso: string; endIso: string }[] = [];
  for (
    let time = first;
    time + duration <= Date.parse(input.endIso) && slots.length < 16;
    time += step
  ) {
    const parts = Object.fromEntries(
      local.formatToParts(time).map((p) => [p.type, p.value]),
    );
    if (
      ["Sat", "Sun"].includes(parts.weekday) ||
      Number(parts.minute) % 30 !== 0 ||
      Number(parts.hour) < 9 ||
      Number(parts.hour) * 60 + Number(parts.minute) + input.durationMinutes >
        17 * 60
    )
      continue;
    const startIso = new Date(time).toISOString();
    const endIso = new Date(time + duration).toISOString();
    if (
      !busy.blocks.some((b) =>
        doIntervalsOverlap(startIso, endIso, b.start, b.end),
      )
    )
      slots.push({ startIso, endIso });
  }
  return { slots, unknown: busy.unknown, timezone: input.timezone };
}

export async function findTeamSlots(user: string, input: WindowInput) {
  validateWindow(input, Date.now());
  return findSlots(input, await readBusy(user, input));
}
