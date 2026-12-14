import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  streamAgentReply,
  type AgentEvent,
} from "../src/services/agent.service.js";

const mock = vi.hoisted(() => ({
  stream: vi.fn(),
  plans: [] as { model: string; maxRetries: number }[][],
}));
vi.mock("@mastra/core/mastra", () => ({ Mastra: class {} }));
vi.mock("@mastra/core/agent", () => ({
  Agent: class {
    constructor(opts: { model: (typeof mock.plans)[number] }) {
      mock.plans.push(opts.model);
    }
    stream = mock.stream;
  },
}));
vi.mock("../src/config/memory.js", () => ({
  createAgentMemory: () => ({ getThreadById: async () => null }),
}));
vi.mock("../src/services/agent-tools.service.js", () => ({
  createCalendarTools: () => ({}),
}));

beforeEach(() => {
  vi.stubEnv("AI_MODEL", "google/gemini-3.5-flash");
  vi.stubEnv("GOOGLE_API_KEY", "fixture");
  vi.stubEnv("HF_TOKEN", "fixture");
  vi.stubEnv("HF_MODEL", "Qwen/sample");
  vi.stubEnv("GEMINI_FALLBACK_MODEL", undefined);
  vi.stubEnv("HF_FALLBACK_ENABLED", undefined);
  mock.plans.length = 0;
  mock.stream.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const error = (statusCode: number) => ({
  type: "error",
  payload: {
    error: {
      statusCode,
      url: "https://router.huggingface.co/v1/chat/completions",
      message: "private provider content",
    },
  },
});
async function run(...chunks: unknown[]) {
  const events: AgentEvent[] = [];
  mock.stream.mockResolvedValueOnce({ fullStream: chunks });
  await streamAgentReply({
    threadId: "thread",
    authUserId: "auth",
    userId: "owner",
    message: "Test",
    onEvent: (e) => events.push(e),
  });
  return events;
}
it("uses one stream and reports the model that actually answered", async () => {
  const events = await run(
    { type: "text-delta", payload: { text: "ok" } },
    {
      type: "step-finish",
      payload: {
        metadata: { modelId: "gemini-3.1-flash-lite", modelProvider: "google" },
      },
    },
  );
  expect(mock.plans).toEqual([
    [
      { model: "google/gemini-3.5-flash", maxRetries: 2 },
      { model: "google/gemini-3.1-flash-lite", maxRetries: 0 },
      { model: "huggingface/Qwen/sample", maxRetries: 0 },
    ],
  ]);
  expect(events.find((e) => e.type === "telemetry")?.telemetry).toMatchObject({
    model: "google/gemini-3.1-flash-lite",
  });
  expect(events.at(-1)?.type).toBe("completed");
});
it("honours disabled fallbacks and keeps upstream data out of chat", async () => {
  vi.stubEnv("HF_FALLBACK_ENABLED", "false");
  vi.stubEnv("GEMINI_FALLBACK_MODEL", "off");
  const events = await run(error(503));
  expect(mock.plans[0]).toHaveLength(1);
  expect(events.at(-1)?.message).toMatch(/temporarily busy/);
  expect(JSON.stringify(events)).not.toContain("private provider content");
});
it("never starts the chat again after staging a draft", async () => {
  const events = await run(
    {
      type: "tool-result",
      payload: { result: { status: "pending", actionId: "draft" } },
    },
    error(503),
  );
  expect(events.at(-1)).toMatchObject({
    type: "error",
    message: expect.stringContaining("Check Review"),
  });
  expect(mock.stream).toHaveBeenCalledTimes(1);
});
it("pauses a credits-blocked fallback, then permits it after 15 minutes", async () => {
  vi.useFakeTimers();
  const now = Date.now();
  const events = await run(error(402));
  expect(events.at(-1)?.message).toContain("credits");
  await run(error(503));
  expect(mock.plans[1].some((e) => e.model.startsWith("huggingface/"))).toBe(
    false,
  );
  vi.setSystemTime(now + 15 * 60_000 + 1);
  await run(error(503));
  expect(mock.plans[2].at(-1)?.model).toBe("huggingface/Qwen/sample");
});
