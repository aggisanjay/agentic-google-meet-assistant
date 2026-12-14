import { Mastra } from "@mastra/core/mastra";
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
    return process.env.HF_MODEL.startsWith("huggingface/")
      ? process.env.HF_MODEL
      : `huggingface/${process.env.HF_MODEL}`;
  }
  return "huggingface/Qwen/Qwen3.8-27B";
}

// The default provider logger includes upstream request bodies and headers.
// We record classified failures and model IDs without dumping prompts.
const calendarRuntime = new Mastra({ logger: false });
const HF_COOLDOWN_MS = 15 * 60 * 1000;
let hfUnavailableUntil = 0;

function modelPlan(primary: string) {
  // Keep retries inside the failing model call. Never replay the chat,
  // its tool calls or its memory writes to switch providers.
  const models = [{ model: primary, maxRetries: 2 }];
  const backup =
    process.env.GEMINI_FALLBACK_MODEL?.trim() ?? "gemini-3.1-flash-lite";
  if (primary.startsWith("google/gemini-") && backup && backup !== "off") {
    const model = backup.startsWith("google/") ? backup : `google/${backup}`;
    if (model !== primary) models.push({ model, maxRetries: 0 });
  }
  if (
    process.env.HF_TOKEN &&
    process.env.HF_FALLBACK_ENABLED !== "false" &&
    !primary.startsWith("huggingface/") &&
    Date.now() >= hfUnavailableUntil
  ) {
    models.push({ model: getHfModelName(), maxRetries: 0 });
  }
  return models;
}

function failureDetails(error: unknown) {
  const api = error as
    | {
        statusCode?: number;
        url?: string;
        responseHeaders?: Record<string, string>;
      }
    | undefined;
  const status = api?.statusCode;
  const hfBilling =
    status === 402 &&
    (api?.url?.startsWith("https://router.huggingface.co/") ||
      api?.responseHeaders?.["x-error-code"] === "PrepaidCreditsRequired");
  if (hfBilling) {
    hfUnavailableUntil = Date.now() + HF_COOLDOWN_MS;
    console.warn(
      "Hugging Face returned 402. Check inference credits. Backup paused for 15 minutes.",
    );
    return {
      category: "billing",
      message:
        "AI chat is unavailable. The Hugging Face provider needs credits. Try again later or use Plan and Review.",
    };
  }
  if (status === 402)
    return {
      category: "billing",
      message:
        "AI chat is unavailable because a provider needs credits. Please contact the app owner.",
    };
  if (status === 429)
    return {
      category: "rate_limit",
      message: "AI chat has reached a usage limit. Please try again later.",
    };
  if (status === 503 || status === 502 || status === 504)
    return {
      category: "busy",
      message:
        "The AI service is temporarily busy. Try again shortly or use Plan and Review.",
    };
  return {
    category: "model_error",
    message:
      "AI chat could not finish. Check Review for any drafts before trying again.",
  };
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
  models: ReturnType<typeof modelPlan>,
  input: StreamAgentReplyInput,
  memory: ReturnType<typeof createAgentMemory>,
  telemetry: TelemetryTracker,
  progress: { staged: boolean },
): Promise<{ tokenCount: number }> {
  const timezone = resolveTimezone(input.timezone);

  const agent = new Agent({
    mastra: calendarRuntime,
    id: "meeting-assistant",
    name: "Meeting Assistant",
    instructions: getAgentInstructions(timezone),
    model: models,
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
      throw chunk.payload.error ?? new Error("Stream error occurred");
    }

    if (chunk.type === "step-finish") {
      const id = chunk.payload.metadata?.modelId;
      const provider = chunk.payload.metadata?.modelProvider;
      const used = models.find(
        ({ model }) => model === `${provider}/${id}` || model === id,
      );
      if (used) {
        telemetry.recordModel(used.model);
        if (used.model !== models[0].model)
          console.info("Used fallback model", used.model);
      }
      continue;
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

  const existingThread = await memory.getThreadById({
    threadId: input.threadId,
  });
  if (existingThread && existingThread.resourceId !== input.authUserId) {
    throw new Error("Unauthorized: Thread belongs to another user");
  }
  const primaryModel = modelName();
  const models = modelPlan(primaryModel);
  const telemetry = new TelemetryTracker(
    input.authUserId,
    input.threadId,
    primaryModel,
  );

  input.onEvent({
    type: "started",
    message: "Agent is planning",
  });

  const progress = { staged: false };
  try {
    await runModelStream(models, input, memory, telemetry, progress);
  } catch (error) {
    const failure = failureDetails(error);
    telemetry.recordFailure(error, failure.category);
    telemetry.finalize();
    input.onEvent({
      type: "error",
      message: progress.staged
        ? "The response stopped after preparing a draft. Check Review before trying again."
        : failure.message,
    });
    return;
  }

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
