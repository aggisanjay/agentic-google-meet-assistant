import { Router } from "express";
import { z } from "zod";
import { getAuthUser, requireSession } from "../middleware/requireSession.js";
import { decide, history, propose } from "../services/actions.js";
import {
  findTeamSlots,
  PlanningError,
  windowSchema,
} from "../services/planning.js";
import { draftSchema } from "../services/proposals.js";
import { listUpcomingMeetings } from "../services/calendar.service.js";

export const assistant = Router();
assistant.use(requireSession);
assistant.get("/actions", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.json({ actions: await history(getAuthUser(req).authUserId) });
  } catch {
    res
      .status(503)
      .json({
        error: "Review history is unavailable. Check the database migration.",
      });
  }
});
assistant.get("/agenda", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const items = await listUpcomingMeetings({
      authUserId: getAuthUser(req).authUserId,
      maxResults: 8,
    });
    res.json({
      meetings: items.map(({ id, title, start, end, htmlLink, meetLink }) => ({
        id,
        title,
        start,
        end,
        htmlLink,
        meetLink,
      })),
    });
  } catch {
    res
      .status(502)
      .json({
        error: "Could not load your agenda. Reconnect Google Calendar.",
      });
  }
});
assistant.post("/slots", async (req, res) => {
  const value = windowSchema.safeParse(req.body);
  if (!value.success)
    return res
      .status(400)
      .json({
        error: "Check the date range, duration and guest emails (up to 20).",
      });
  try {
    res.json(await findTeamSlots(getAuthUser(req).authUserId, value.data));
  } catch (e) {
    res
      .status(422)
      .json({
        error:
          e instanceof PlanningError
            ? e.message
            : "Unable to check availability. Reconnect Google Calendar.",
      });
  }
});
assistant.post("/actions", async (req, res) => {
  const draft = draftSchema.safeParse(req.body);
  if (!draft.success)
    return res
      .status(400)
      .json({ error: "Check the required fields, email addresses and times." });
  try {
    res
      .status(201)
      .json({ action: await propose(getAuthUser(req).authUserId, draft.data) });
  } catch (e) {
    res
      .status(422)
      .json({
        error:
          e instanceof PlanningError
            ? e.message
            : "Could not prepare this request. Check your connection and try again.",
      });
  }
});
assistant.post("/actions/:id/:decision", async (req, res) => {
  const input = z
    .object({ id: z.string().uuid(), decision: z.enum(["approve", "reject"]) })
    .safeParse(req.params);
  if (!input.success)
    return res.status(400).json({ error: "Invalid decision." });
  const { id, decision } = input.data;
  try {
    const action = await decide(getAuthUser(req).authUserId, id, decision);
    if (!action)
      return res
        .status(409)
        .json({ error: "This request expired or has already been processed." });
    res.json({ action });
  } catch {
    res
      .status(503)
      .json({
        error: "Could not verify the decision. Refresh before trying again.",
      });
  }
});
