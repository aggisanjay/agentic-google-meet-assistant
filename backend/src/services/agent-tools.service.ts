import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import {
  checkAvailabilityAndConflicts,
  listUpcomingMeetings,
  searchMeetings,
} from "./calendar.service.js";

import { propose } from "./actions.js";
import { findTeamSlots, PlanningError, windowSchema } from "./planning.js";
import {
  createInput,
  moveInput,
  cancelInput,
  emailInput,
  type Draft,
} from "./proposals.js";

const operations = {
  propose,
  findTeamSlots,
  listUpcomingMeetings,
  searchMeetings,
  checkAvailabilityAndConflicts,
};
function failure(e: unknown) {
  return {
    success: false,
    error:
      e instanceof PlanningError
        ? e.message
        : "Unable to verify this request. Check the connection and details.",
  };
}

const isoDateTimeSchema = z
  .string()
  .describe("ISO-8601 formatted datetime string (e.g. 2026-10-23T10:00:00Z)");

export function createCalendarTools(
  authUserId: string,
  defaultTimezone = "UTC",
  services = operations,
) {
  async function stage(draft: Draft) {
    try {
      const item = await services.propose(authUserId, draft);
      return {
        success: true,
        status: "pending",
        actionId: item.id,
        unknown: item.payload.unknown,
        info: "Awaiting approval in Review. Nothing has been sent or changed.",
      };
    } catch (e) {
      return failure(e);
    }
  }
  return {
    listUpcomingMeetings: createTool({
      id: "listUpcomingMeetings",
      description:
        "List Google Calendar events for a defined time window. Use todayOnly=true for today's agenda in user's timezone.",
      inputSchema: z.object({
        maxResults: z.number().int().min(1).max(50).optional(),
        todayOnly: z
          .boolean()
          .optional()
          .describe(
            "If true, calculates day boundaries strictly in user's timezone",
          ),
        timezone: z
          .string()
          .optional()
          .describe(
            "IANA timezone identifier, e.g. America/New_York, Asia/Kolkata",
          ),
        timeMin: isoDateTimeSchema.optional(),
        timeMax: isoDateTimeSchema.optional(),
      }),
      execute: async ({
        maxResults,
        todayOnly,
        timezone,
        timeMin,
        timeMax,
      }) => {
        try {
          const meetings = await services.listUpcomingMeetings({
            authUserId,
            maxResults,
            todayOnly,
            timezone: timezone || defaultTimezone,
            timeMin,
            timeMax,
          });
          return { success: true, count: meetings.length, meetings };
        } catch (error: any) {
          return {
            success: false,
            error:
              error?.message || "Failed to list meetings from Google Calendar",
          };
        }
      },
    }),

    searchMeetings: createTool({
      id: "searchMeetings",
      description:
        "Search Google Calendar events by title, description, or attendee keywords.",
      inputSchema: z.object({
        query: z
          .string()
          .min(1)
          .describe("Search text or attendee name/email to match"),
        timeMin: isoDateTimeSchema.optional(),
        timeMax: isoDateTimeSchema.optional(),
        maxResults: z.number().int().min(1).max(25).optional(),
      }),
      execute: async ({ query, timeMin, timeMax, maxResults }) => {
        try {
          const results = await services.searchMeetings({
            authUserId,
            query,
            timeMin,
            timeMax,
            maxResults,
          });
          return { success: true, count: results.length, meetings: results };
        } catch (error: any) {
          return {
            success: false,
            error: error?.message || "Failed to search meetings",
          };
        }
      },
    }),

    checkCalendarBusy: createTool({
      id: "checkCalendarBusy",
      description:
        "Check availability and detect overlapping meetings between start and end ISO datetimes.",
      inputSchema: z.object({
        startIso: isoDateTimeSchema,
        endIso: isoDateTimeSchema,
      }),
      execute: async ({ startIso, endIso }) => {
        try {
          const result = await services.checkAvailabilityAndConflicts({
            authUserId,
            startIso,
            endIso,
          });
          return { success: true, ...result };
        } catch (error: any) {
          return {
            success: false,
            error: error?.message || "Failed to check calendar availability",
          };
        }
      },
    }),

    findTeamSlots: createTool({
      id: "findTeamSlots",
      description:
        "Find up to sixteen weekday openings between 9 and 5 in the user's time zone across everyone’s calendars. Report unverified guests.",
      inputSchema: windowSchema,
      execute: async (input) => {
        try {
          return {
            success: true,
            ...(await services.findTeamSlots(authUserId, input)),
          };
        } catch (e) {
          return failure(e);
        }
      },
    }),
    createMeeting: createTool({
      id: "createMeeting",
      description:
        "Prepare an invitation and agenda for review. Does not book.",
      inputSchema: createInput,
      execute: async (input) => stage({ ...input, kind: "create" }),
    }),
    rescheduleMeeting: createTool({
      id: "rescheduleMeeting",
      description: "Prepare a time change for a specific event for review.",
      inputSchema: moveInput,
      execute: async (input) => stage({ ...input, kind: "move" }),
    }),
    cancelMeeting: createTool({
      id: "cancelMeeting",
      description: "Prepare a cancellation for review.",
      inputSchema: cancelInput,
      execute: async (input) => stage({ ...input, kind: "cancel" }),
    }),
    draftEmail: createTool({
      id: "draftEmail",
      description:
        "Draft a separate Gmail message for review, optionally for later delivery. Only when explicitly requested.",
      inputSchema: emailInput,
      execute: async (input) => stage({ ...input, kind: "email" }),
    }),
  };
}
