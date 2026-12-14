import { Router } from "express";
import { z } from "zod";
import { getAuthUser, requireSession } from "../middleware/requireSession.js";
import {
  deleteUserThread,
  getThreadMessages,
  listUserThreads,
  streamAgentReply,
} from "../services/agent.service.js";

export const agentRoutes = Router();

const chatSchema = z.object({
  message: z.string().trim().min(1).max(5000),
  threadId: z.string().uuid(),
  timezone: z.string().optional(),
});

const threadIdSchema = z.string().uuid();

agentRoutes.use(requireSession);

agentRoutes.get("/threads", async (req, res) => {
  try {
    const auth = getAuthUser(req);
    const threads = await listUserThreads(auth.authUserId);
    res.json({ threads });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "failed to list threads";
    res.status(500).json({ error: message });
  }
});

agentRoutes.get("/threads/:threadId", async (req, res) => {
  const parsed = threadIdSchema.safeParse(req.params.threadId);

  if (!parsed.success) {
    res.status(400).json({ error: "Invalid threadId" });
    return;
  }
  try {
    const auth = getAuthUser(req);
    const messages = await getThreadMessages(auth.authUserId, parsed.data);
    res.json({ threadId: parsed.data, messages });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "failed to list threads";
    res.status(500).json({ error: message });
  }
});

agentRoutes.delete("/threads/:threadId", async (req, res) => {
  const parsed = threadIdSchema.safeParse(req.params.threadId);

  if (!parsed.success) {
    res.status(400).json({ error: "Invalid threadId" });
    return;
  }

  try {
    const auth = getAuthUser(req);
    await deleteUserThread(auth.authUserId, parsed.data);
    res.json({ success: true, threadId: parsed.data });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "failed to delete thread";
    res.status(500).json({ error: message });
  }
});

// A distinct route makes mixed frontend/backend deployments fail closed.
// Older clients keep /chat, which uses the same proposal-only tools.
agentRoutes.post(["/chat", "/reviewed-chat"], async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid chat body", details: parsed.error.issues });
    return;
  }

  const auth = getAuthUser(req);

  res.status(200);
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  const write = (event: Record<string, unknown>) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  try {
    await streamAgentReply({
      userId: auth.userId,
      authUserId: auth.authUserId,
      threadId: parsed.data.threadId,
      message: parsed.data.message,
      timezone: parsed.data.timezone,
      onEvent: write,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "failed to execute agent stream";
    write({ type: "error", message });
  } finally {
    res.end();
  }
});
