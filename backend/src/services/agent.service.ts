import { Agent } from "@mastra/core/agent";
import { createAgentMemory } from "../config/memory.js";
import { getAgentInstructions } from "../config/agent-instructions.js";
import { createCalendarTools } from "./agent-tools.service.js";
import { TelemetryTracker, recordLatencySample } from "./telemetry.service.js";
import { resolveTimezone } from "../utils/timezone.js";

// Intercept requests to Hugging Face router to ensure OpenAI / Cerebras API compatibility:
// 1. Move any middle system messages (like Mastra working memory) to the top prompt
// 2. Strip unsupported reasoning_content from prior assistant messages
if (
  typeof globalThis.fetch === "function" &&
  !(globalThis as any).__hfFetchPatched
) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async function (input, init) {
    if (
      typeof input === "string" &&
      input.includes("router.huggingface.co") &&
      init?.body
    ) {
      try {
        const parsed = JSON.parse(init.body.toString());
        if (Array.isArray(parsed.messages)) {
          const systemParts: string[] = [];
          const nonSystemMessages: any[] = [];
          for (const msg of parsed.messages) {
            if (msg.role === "system") {
              systemParts.push(
                typeof msg.content === "string"
                  ? msg.content
                  : JSON.stringify(msg.content),
              );
            } else {
              if (
                msg &&
                typeof msg === "object" &&
                "reasoning_content" in msg
              ) {
                delete msg.reasoning_content;
              }
              nonSystemMessages.push(msg);
            }
          }
          parsed.messages = [
            ...(systemParts.length > 0
              ? [{ role: "system", content: systemParts.join("\n\n") }]
              : []),
            ...nonSystemMessages,
          ];
          init.body = JSON.stringify(parsed);
        }
      } catch {}
    }
    return originalFetch.call(this, input, init);
  };
  (globalThis as any).__hfFetchPatched = true;
}

export type AgentEvent = {
  type:
    | "started"
    | "progress"
    | "token"
    | "provenance"
    | "telemetry"
    | "completed"
    | "error";
  message?: string;
  token?: string;
  provenance?: unknown;
  telemetry?: unknown;
};

export type StreamAgentReplyInput = {
  userId: string;
  authUserId: string;
  threadId: string;
  message: string;
  timezone?: string;
  onEvent: (event: AgentEvent) => void;
};

export type ThreadSummary = {
  id: string;
  title: string;
  updatedAt: string;
};

export type ThreadMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
};

function normalizeApiKeys() {
  if (!process.env.GOOGLE_API_KEY && process.env.GOOGLE_GEMINI_API_KEY) {
    process.env.GOOGLE_API_KEY = process.env.GOOGLE_GEMINI_API_KEY;
  }
  if (
    !process.env.GOOGLE_GENERATIVE_AI_API_KEY &&
    process.env.GOOGLE_GEMINI_API_KEY
  ) {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY =
      process.env.GOOGLE_GEMINI_API_KEY;
  }
  if (!process.env.HF_TOKEN) {
    const hfKey = process.env.HUGGINGFACE_API_KEY || process.env.HF_API_KEY;
    if (hfKey) {
      process.env.HF_TOKEN = hfKey;
    }
  }
}

export function modelName(): string {
  if (process.env.AI_MODEL) {
    return process.env.AI_MODEL.includes("/")
      ? process.env.AI_MODEL
      : `google/${process.env.AI_MODEL}`;
  }
  if (
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GOOGLE_GEMINI_API_KEY
  ) {
    return "google/gemini-3.5-flash";
  }
  if (
    process.env.HF_TOKEN ||
    process.env.HUGGINGFACE_API_KEY ||
    process.env.HF_API_KEY
  ) {
    return getHfModelName();
  }
  return `openai/${process.env.AI_MODEL ?? "gpt-4o-mini"}`;
}

export function getHfModelName(): string {
  if (process.env.HF_MODEL) {
    return process.env.HF_MODEL.includes("/")
      ? process.env.HF_MODEL
      : `huggingface/${process.env.HF_MODEL}`;
  }
  return "huggingface/Qwen/Qwen3.8-27B";
}

export function isRateLimitOrQuotaError(error: unknown): boolean {
  if (!error) return false;
  const msg = (
    error instanceof Error ? error.message : String(error)
  ).toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("quota") ||
    msg.includes("rate limit") ||
    msg.includes("rate_limit") ||
    msg.includes("resource_exhausted") ||
    msg.includes("overloaded") ||
    msg.includes("too many requests") ||
    msg.includes("capacity")
  );
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!content || typeof content !== "object") return "";

  const record = content as {
    content?: unknown;
    parts?: Array<{ type?: string; text?: string }>;
  };

  if (typeof record.content === "string" && record.content.trim()) {
    return record.content.trim();
  }

  if (!Array.isArray(record.parts)) return "";
  return record.parts
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text!.trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

export async function listUserThreads(
  authUserId: string,
): Promise<ThreadSummary[]> {
  const memory = createAgentMemory();

  const result = await memory.listThreads({
    filter: { resourceId: authUserId },
    perPage: 30,
    orderBy: { field: "updatedAt", direction: "DESC" },
  });

  return result.threads.map((thread) => ({
    id: thread.id,
    title: thread.title?.trim() || "Untitled Chat",
    updatedAt:
      thread.updatedAt instanceof Date
        ? thread.updatedAt.toISOString()
        : String(thread.updatedAt),
  }));
}

export async function getThreadMessages(
  authUserId: string,
  threadId: string,
): Promise<ThreadMessage[]> {
  const memory = createAgentMemory();

  const thread = await memory.getThreadById({
    threadId,
    resourceId: authUserId,
  });

  if (!thread || thread.resourceId !== authUserId) {
    throw new Error("Thread not found");
  }

  const recalledMemoryData = await memory.recall({
    threadId,
    resourceId: authUserId,
    perPage: false,
  });

  const messages: ThreadMessage[] = [];

  for (const message of recalledMemoryData.messages) {
    const content = messageText(message.content);

    if (!content) {
      continue;
    }

    const role: ThreadMessage["role"] =
      message.role === "user" || message.role === "assistant"
        ? message.role
        : "system";

    messages.push({
      id: message.id,
      role,
      content,
    });
  }

  return messages;
}

export async function deleteUserThread(
  authUserId: string,
  threadId: string,
): Promise<void> {
  const memory = createAgentMemory();

  const thread = await memory.getThreadById({
    threadId,
    resourceId: authUserId,
  });

  if (!thread || thread.resourceId !== authUserId) {
    throw new Error("Thread not found");
  }

  await memory.deleteThread(threadId);
}

async function runModelStream(
  model: string,
  input: StreamAgentReplyInput,
  memory: ReturnType<typeof createAgentMemory>,
  telemetry: TelemetryTracker,
  progress: { staged: boolean },
): Promise<{ tokenCount: number }> {
  const timezone = resolveTimezone(input.timezone);

  const agent = new Agent({
    id: "meeting-assistant",
    name: "Meeting Assistant",
    instructions: getAgentInstructions(timezone),
    model,
    tools: createCalendarTools(input.authUserId, timezone),
    memory,
  });

  const result = await agent.stream(input.message, {
    memory: {
      resource: input.authUserId,
      thread: input.threadId,
    },
  });

  let tokenCount = 0;

  for await (const chunk of result.fullStream) {
    // Detect error chunks emitted by Mastra's stream
    if (chunk.type === "error") {
      const payloadError =
        (chunk as any).payload?.error || (chunk as any).error;
      const errorMsg =
        payloadError instanceof Error
          ? payloadError.message
          : typeof payloadError === "string"
            ? payloadError
            : JSON.stringify(payloadError || {});
      throw new Error(errorMsg || "Stream error occurred");
    }

    if (chunk.type === "tool-call") {
      telemetry.incrementToolCall();
      input.onEvent({
        type: "progress",
        message: `Executing ${chunk.payload.toolName}`,
      });
      continue;
    }

    if (chunk.type === "tool-result") {
      const toolResult = (chunk as any).payload?.result;
      if (toolResult && typeof toolResult === "object") {
        if (toolResult.status === "pending" && toolResult.actionId) {
          progress.staged = true;
          input.onEvent({ type: "progress", message: "Draft ready in Review" });
        }
        for (const meeting of toolResult.meetings ?? []) {
          if (meeting.provenance)
            input.onEvent({
              type: "provenance",
              provenance: meeting.provenance,
            });
        }
        if (toolResult.provenance) {
          input.onEvent({
            type: "provenance",
            provenance: toolResult.provenance,
          });
        }
      }
      continue;
    }

    if (chunk.type === "text-delta") {
      const text = chunk.payload.text;
      if (text) {
        tokenCount++;
        telemetry.recordFirstToken();
        input.onEvent({
          type: "token",
          token: text,
        });
      }
    }
  }

  if (tokenCount === 0) {
    throw new Error("Model failed to generate response tokens");
  }

  // Record approximate token usage: input words * 1.3, output tokens
  const estimatedInputTokens =
    Math.round(input.message.split(/\s+/).length * 1.5) + 350;
  telemetry.recordTokens(estimatedInputTokens, tokenCount);

  return { tokenCount };
}

export async function streamAgentReply(input: StreamAgentReplyInput) {
  normalizeApiKeys();

  const hasGeminiKey = Boolean(
    process.env.GOOGLE_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    process.env.GOOGLE_GEMINI_API_KEY,
  );
  const hasHfToken = Boolean(
    process.env.HF_TOKEN ||
    process.env.HUGGINGFACE_API_KEY ||
    process.env.HF_API_KEY,
  );
  const hasOpenAiKey = Boolean(process.env.OPENAI_API_KEY);

  if (!hasGeminiKey && !hasHfToken && !hasOpenAiKey) {
    throw new Error(
      "No AI provider key found. Please configure GOOGLE_GEMINI_API_KEY or HF_TOKEN.",
    );
  }

  const memory = createAgentMemory();

  // Enforce thread ownership validation to prevent cross-user thread hijacking
  try {
    const existingThread = await memory.getThreadById({
      threadId: input.threadId,
    });
    if (
      existingThread &&
      existingThread.resourceId &&
      existingThread.resourceId !== input.authUserId
    ) {
      throw new Error("Unauthorized: Thread belongs to another user");
    }
  } catch (err: any) {
    if (err?.message?.includes("Unauthorized")) {
      throw err;
    }
  }

  const primaryModel = modelName();
  const hfModel = getHfModelName();
  const telemetry = new TelemetryTracker(
    input.authUserId,
    input.threadId,
    primaryModel,
  );

  input.onEvent({
    type: "started",
    message: "Agent is planning",
  });

  let finished = false;
  const progress = { staged: false };

  try {
    await runModelStream(primaryModel, input, memory, telemetry, progress);
    finished = true;
  } catch (error: any) {
    const isLimit = isRateLimitOrQuotaError(error);
    console.warn(
      `Primary model (${primaryModel}) failed:`,
      error?.message || error,
    );

    if (progress.staged) {
      input.onEvent({
        type: "error",
        message:
          "The response stopped after preparing a draft. Check Review before trying again.",
      });
      return;
    }
    if (hasHfToken && primaryModel !== hfModel) {
      input.onEvent({
        type: "progress",
        message: "Primary model busy, switching to backup provider...",
      });

      try {
        await runModelStream(hfModel, input, memory, telemetry, progress);
        finished = true;
      } catch (hfError: any) {
        telemetry.recordFailure(hfError, "provider_fallback_failure");
        console.error(
          `Hugging Face fallback (${hfModel}) failed:`,
          hfError?.message || hfError,
        );
        throw new Error(
          "The assistant is temporarily busy. Please try again in a moment.",
        );
      }
    } else {
      telemetry.recordFailure(error, isLimit ? "rate_limit" : "model_error");
      if (isLimit) {
        throw new Error(
          "The assistant is temporarily busy due to rate limits. Please try again shortly.",
        );
      }
      throw error;
    }
  }

  if (finished) {
    const metrics = telemetry.finalize();
    if (metrics.totalDurationMs) {
      recordLatencySample(metrics.totalDurationMs);
    }

    input.onEvent({
      type: "telemetry",
      telemetry: metrics,
    });

    const thread = await memory.getThreadById({
      threadId: input.threadId,
      resourceId: input.authUserId,
    });

    if (thread && !thread.title?.trim()) {
      await memory.updateThread({
        id: thread.id,
        title: input.message.slice(0, 80),
        metadata: thread.metadata ?? {},
      });
    }

    input.onEvent({
      type: "completed",
      message: "done",
    });
  }
}
