import { z } from "zod";
import { calendarForUser } from "./calendar.service.js";
import {
  attendees,
  timestamp,
  uniqueEmails,
  PlanningError,
  readBusy,
} from "./planning.js";
import { doIntervalsOverlap } from "../utils/timezone.js";

const eventId = z.string().regex(/^[a-zA-Z0-9_-]{1,1024}$/);
const title = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .regex(/^[^\r\n]+$/);
const times = { startIso: timestamp, endIso: timestamp };
export const createInput = z.object({
  title,
  ...times,
  attendeeEmails: attendees.optional(),
  description: z
    .string()
    .trim()
    .max(5000)
    .optional()
    .describe("Meeting agenda"),
  addGoogleMeet: z.boolean().optional(),
});
export const moveInput = z.object({ eventId, ...times });
export const cancelInput = z.object({ eventId });
export const emailInput = z.object({
  to: attendees.min(1),
  subject: title,
  body: z.string().trim().min(1).max(10000),
  sendAt: timestamp
    .optional()
    .describe("Only for an explicitly requested future delivery"),
});
export const draftSchema = z.discriminatedUnion("kind", [
  createInput.extend({ kind: z.literal("create") }),
  moveInput.extend({ kind: z.literal("move") }),
  cancelInput.extend({ kind: z.literal("cancel") }),
  emailInput.extend({ kind: z.literal("email") }),
]);
export type Draft = z.infer<typeof draftSchema>;
type Original = {
  title: string;
  eventId: string;
  etag: string;
  originalStart: string;
  originalEnd: string;
  attendeeEmails: string[];
};
export type Reviewed =
  | Extract<Draft, { kind: "email" }>
  | (Extract<Draft, { kind: "create" }> & {
      attendeeEmails: string[];
      unknown: string[];
    })
  | (Extract<Draft, { kind: "move" }> & Original & { unknown: string[] })
  | (Extract<Draft, { kind: "cancel" }> & Original);

async function original(user: string, id: string): Promise<Original> {
  const cal = await calendarForUser(user);
  const { data } = await cal.events.get({ calendarId: "primary", eventId: id });
  if (
    data.status === "cancelled" ||
    data.recurrence?.length ||
    !data.etag ||
    data.attendeesOmitted ||
    !data.start?.dateTime ||
    !data.end?.dateTime ||
    data.organizer?.self !== true
  )
    throw new PlanningError(
      "Choose a single timed meeting that you organize, or edit it in Google Calendar.",
    );
  const emails = (data.attendees ?? [])
    .filter((a) => !a.self)
    .map((a) => a.email ?? "");
  const list = attendees.safeParse(emails);
  if (!list.success)
    throw new PlanningError("Review this guest list in Google Calendar.");
  return {
    eventId: id,
    etag: data.etag,
    title: data.summary || "(Untitled)",
    originalStart: data.start.dateTime,
    originalEnd: data.end.dateTime,
    attendeeEmails: uniqueEmails(list.data),
  };
}

export async function checkSlot(
  user: string,
  proposal: Extract<Reviewed, { kind: "create" | "move" }>,
) {
  const duration = Date.parse(proposal.endIso) - Date.parse(proposal.startIso);
  if (
    duration <= 0 ||
    duration > 86400000 ||
    Date.parse(proposal.startIso) <= Date.now()
  )
    throw new PlanningError("Choose a future meeting lasting up to 24 hours.");
  // FreeBusy has no event IDs. An overlapping move cannot safely exclude the original event for every guest.
  if (
    proposal.kind === "move" &&
    doIntervalsOverlap(
      proposal.originalStart,
      proposal.originalEnd,
      proposal.startIso,
      proposal.endIso,
    )
  )
    throw new PlanningError(
      "Choose a time outside the original meeting or adjust it directly in Google Calendar.",
    );
  const busy = await readBusy(user, proposal);
  if (
    busy.blocks.some((b) =>
      doIntervalsOverlap(b.start, b.end, proposal.startIso, proposal.endIso),
    )
  )
    throw new PlanningError("This time is busy. Find another opening.");
  return busy.unknown;
}

export async function prepare(user: string, draft: Draft): Promise<Reviewed> {
  if (draft.kind === "email") {
    if (
      draft.sendAt &&
      !(
        Date.parse(draft.sendAt) > Date.now() &&
        Date.parse(draft.sendAt) <= Date.now() + 30 * 86400000
      )
    )
      throw new PlanningError("Schedule email within the next 30 days.");
    return { ...draft, to: uniqueEmails(draft.to) };
  }
  if (draft.kind === "cancel")
    return { ...draft, ...(await original(user, draft.eventId)) };
  const proposal =
    draft.kind === "move"
      ? { ...draft, ...(await original(user, draft.eventId)), unknown: [] }
      : {
          ...draft,
          attendeeEmails: uniqueEmails(draft.attendeeEmails ?? []),
          unknown: [],
        };
  return { ...proposal, unknown: await checkSlot(user, proposal) };
}
