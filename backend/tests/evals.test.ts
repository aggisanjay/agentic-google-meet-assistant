import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import {
  beforeAll,
  afterAll,
  beforeEach,
  describe,
  it,
  expect,
  vi,
} from "vitest";
import { createCalendarTools } from "../src/services/agent-tools.service.js";
import {
  decide,
  expireOldJobs,
  history,
  processNext,
  propose,
} from "../src/services/actions.js";
import { findSlots, readBusy } from "../src/services/planning.js";
import { encodeMail } from "../src/services/gmail.js";

const db = new PGlite();
const freebusy = vi.fn();
const insert = vi.fn(),
  patch = vi.fn(),
  remove = vi.fn(),
  send = vi.fn(),
  get = vi.fn();
vi.mock("../src/db/pool.js", () => ({ getPool: () => db }));
vi.mock("../src/services/token.service.js", () => ({
  getCalendarAccessToken: async () => "fixture",
}));
vi.mock("googleapis", () => ({
  google: {
    auth: {
      OAuth2: class {
        setCredentials() {}
      },
    },
    calendar: () => ({
      freebusy: { query: freebusy },
      events: { insert, patch, delete: remove, get },
    }),
    gmail: () => ({ users: { messages: { send } } }),
  },
}));

const plus = (minutes: number) =>
  new Date(Date.now() + minutes * 60000).toISOString();
const time = { startIso: plus(180), endIso: plus(210) };
const event = {
  kind: "create" as const,
  title: "Design sync",
  attendeeEmails: ["dev@example.org"],
  ...time,
};
const email = {
  kind: "email" as const,
  to: ["alice@example.org"],
  subject: "Résumé",
  body: "A follow-up",
};
const owner = "alice";
const calendar = { primary: { busy: [] }, "dev@example.org": { busy: [] } };
const fixtures = (calendars: object) => ({ data: { calendars } });
beforeAll(async () => {
  await db.exec(
    "CREATE TABLE users (auth_user_id TEXT PRIMARY KEY); INSERT INTO users VALUES ('alice'),('bob');",
  );
  const migration = readFileSync("sql/003_assistant_actions.sql", "utf8");
  await db.exec(migration);
  await db.exec(migration);
}, 30000);
beforeEach(async () => {
  vi.resetAllMocks();
  await db.exec("DELETE FROM assistant_actions");
  freebusy.mockResolvedValue(fixtures(calendar));
  insert.mockImplementation(async ({ requestBody }) => ({
    data: { ...requestBody, hangoutLink: "https://meet.google.com/example" },
  }));
  get.mockResolvedValue({
    data: {
      id: "evt",
      summary: "Design sync",
      etag: "version1",
      organizer: { self: true },
      start: { dateTime: plus(300) },
      end: { dateTime: plus(330) },
    },
  });
  send.mockResolvedValue({ data: { id: "receipt" } });
});
afterAll(() => db.close());

describe("Production tools with fixture Google APIs and an isolated PostgreSQL database", () => {
  it.each([
    ["createMeeting", event],
    ["cancelMeeting", { eventId: "evt" }],
    ["rescheduleMeeting", { eventId: "evt", ...time }],
    ["draftEmail", email],
  ] as const)("stages %s without executing it", async (name, args) => {
    const tools = createCalendarTools(owner);
    const action = await tools[name].execute!(args as never, {} as never);
    expect(action).toMatchObject({ status: "pending" });
    expect(await processNext()).toBe(false);
    expect(await history(owner)).toHaveLength(1);
    for (const write of [insert, patch, remove, send])
      expect(write).not.toHaveBeenCalled();
    expect(Object.keys(tools).join()).not.toMatch(/approve|executeApproved/);
  });
  it("prevents cross-account decisions and replayed approvals", async () => {
    const { id } = await propose(owner, event);
    expect(await history("bob")).toHaveLength(0);
    expect(await decide("bob", id, "approve")).toBeUndefined();
    const both = await Promise.all([
      decide(owner, id, "approve"),
      decide(owner, id, "approve"),
    ]);
    expect(both.filter(Boolean)).toHaveLength(1);
    await Promise.all([processNext(), processNext()]);
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0][0]).toMatchObject({
      sendUpdates: "all",
      requestBody: {
        id: expect.stringMatching(/^[a-f0-9]{64}$/),
        attendees: [{ email: "dev@example.org" }],
        conferenceData: { createRequest: { requestId: id } },
      },
    });
    expect((await history(owner))[0]).toMatchObject({
      status: "completed",
      outcome: { meetLink: "https://meet.google.com/example" },
    });
  });
  it("will not execute a rejected request", async () => {
    const { id } = await propose(owner, event);
    await decide(owner, id, "reject");
    expect(await decide(owner, id, "approve")).toBeUndefined();
    expect(await processNext()).toBe(false);
  });
  it("rejects stale approvals at the database boundary", async () => {
    const { id } = await propose(owner, email);
    await db.exec(
      "UPDATE assistant_actions SET expires_at=now()-interval '1 second'",
    );
    expect(await decide(owner, id, "approve")).toBeUndefined();
    await expireOldJobs();
    expect((await history(owner))[0].status).toBe("expired");
  });
  it("blocks a new conflict after approval", async () => {
    const { id } = await propose(owner, event);
    await decide(owner, id, "approve");
    freebusy.mockResolvedValue(
      fixtures({
        ...calendar,
        primary: { busy: [{ start: time.startIso, end: time.endIso }] },
      }),
    );
    await processNext();
    expect(insert).not.toHaveBeenCalled();
    expect((await history(owner))[0].status).toBe("failed");
  });
  it("does not call hidden calendars free", async () => {
    freebusy.mockResolvedValue(
      fixtures({
        primary: { busy: [] },
        "dev@example.org": { errors: [{ reason: "forbidden" }] },
      }),
    );
    expect((await propose(owner, event)).payload.unknown).toEqual([
      "dev@example.org",
    ]);
  });
  it("blocks a loss of visibility after review", async () => {
    const { id } = await propose(owner, event);
    await decide(owner, id, "approve");
    freebusy.mockResolvedValue(fixtures({ primary: { busy: [] } }));
    await processNext();
    expect(insert).not.toHaveBeenCalled();
  });
  it("fails closed on missing owner availability", async () => {
    freebusy.mockResolvedValue(fixtures({}));
    await expect(readBusy(owner, event)).rejects.toThrow(/verified/);
  });
  it("merges multiple calendars and checks local business hours across DST", () => {
    const result = findSlots(
      {
        startIso: "2027-03-12T22:00:00Z",
        endIso: "2027-03-15T16:00:00Z",
        timezone: "America/New_York",
        durationMinutes: 30,
        attendeeEmails: [],
      },
      {
        blocks: [
          { start: "2027-03-15T13:00:00Z", end: "2027-03-15T13:30:00Z" },
          { start: "2027-03-15T13:15:00Z", end: "2027-03-15T14:00:00Z" },
        ],
        unknown: [],
      },
      0,
    );
    expect(result.slots[0].startIso).toBe("2027-03-15T14:00:00.000Z");
  });
  it("will not send early and allows withdrawing a queued email", async () => {
    const { id } = await propose(owner, { ...email, sendAt: plus(45) });
    await decide(owner, id, "approve");
    expect(await processNext()).toBe(false);
    expect((await decide(owner, id, "reject")).status).toBe("rejected");
    expect(send).not.toHaveBeenCalled();
  });
  it("delivers an approved message only once with retries disabled", async () => {
    const { id } = await propose(owner, email);
    await decide(owner, id, "approve");
    await processNext();
    await processNext();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1].retry).toBe(false);
    expect((await history(owner))[0].outcome.messageId).toBe("receipt");
  });
  it("rejects injected headers and encodes unicode text", () => {
    expect(() =>
      encodeMail({ ...email, subject: "Re\r\nBcc: b@example.org" }),
    ).toThrow();
    expect(Buffer.from(encodeMail(email), "base64url").toString()).toContain(
      Buffer.from(email.subject).toString("base64"),
    );
  });
  it("uses the reviewed version when cancelling an event", async () => {
    const { id } = await propose(owner, { kind: "cancel", eventId: "evt" });
    await decide(owner, id, "approve");
    remove.mockRejectedValue({ code: 412 });
    await processNext();
    expect(remove.mock.calls[0][1].headers["If-Match"]).toBe("version1");
    expect((await history(owner))[0].outcome.error).toMatch(/changed/);
  });
  it("does not replay interrupted jobs after a restart", async () => {
    const { id } = await propose(owner, email);
    await decide(owner, id, "approve");
    await db.exec(
      "UPDATE assistant_actions SET status='running',started_at=now()-interval '6 minutes'",
    );
    await expireOldJobs();
    expect(await processNext()).toBe(false);
    expect((await history(owner))[0].status).toBe("failed");
  });
  it("refuses to stage an event in the past", async () => {
    await expect(
      propose(owner, { ...event, startIso: plus(-60), endIso: plus(-30) }),
    ).rejects.toThrow(/future/);
  });
});

import express from "express";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { assistant } from "../src/routes/assistant.routes.js";

vi.mock("../src/config/descope.js", () => ({
  descopeClient: {
    validateSession: async (id: string) => ({ token: { sub: id } }),
  },
}));
vi.mock("../src/repositories/user.repository.js", () => ({
  ensureUser: async ({ authUserId }: { authUserId: string }) => ({
    id: authUserId,
  }),
}));
it("authenticates the HTTP routes and executes only the reviewed payload", async () => {
  const server = express()
    .use(express.json())
    .use("/api/assistant", assistant)
    .listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const base =
      "http://127.0.0.1:" +
      (server.address() as AddressInfo).port +
      "/api/assistant/actions";
    const post = (path: string, user: string, body: object) =>
      fetch(base + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + user,
        },
        body: JSON.stringify(body),
      });
    expect((await fetch(base)).status).toBe(401);
    expect((await post("", owner, { ...event, title: "" })).status).toBe(400);
    const draft = await post("", owner, {
      ...event,
      owner: "bob",
      status: "queued",
    });
    expect(draft.status).toBe(201);
    const { action } = await draft.json();
    expect(action.status).toBe("pending");
    const path = "/" + action.id + "/approve";
    expect((await post(path, "bob", {})).status).toBe(409);
    expect(
      (await post(path, owner, { title: "Different meeting" })).status,
    ).toBe(200);
    expect((await post(path, owner, {})).status).toBe(409);
    await processNext();
    expect(insert.mock.calls[0][0].requestBody.summary).toBe(event.title);
  } finally {
    server.close();
  }
});
it("moves a reviewed event with conditional updates", async () => {
  const { id } = await propose(owner, {
    kind: "move",
    eventId: "evt",
    ...time,
  });
  patch.mockResolvedValue({
    data: {
      id: "evt",
      start: { dateTime: time.startIso },
      end: { dateTime: time.endIso },
    },
  });
  await decide(owner, id, "approve");
  await processNext();
  expect(patch).toHaveBeenCalledTimes(1);
  expect(patch.mock.calls[0][1].headers["If-Match"]).toBe("version1");
  expect((await history(owner))[0].status).toBe("completed");
});
it("reconciles a duplicate create receipt by its stable event ID", async () => {
  const { id } = await propose(owner, event);
  insert.mockRejectedValue({ code: 409 });
  get.mockImplementation(async ({ eventId }) => ({
    data: { id: eventId, status: "confirmed" },
  }));
  await decide(owner, id, "approve");
  await processNext();
  expect((await history(owner))[0]).toMatchObject({
    status: "completed",
    outcome: { eventId: insert.mock.calls[0][0].requestBody.id },
  });
});
it("returns afternoon options in India and deduplicates the list of guests", async () => {
  const next = new Date(Date.now() + 7 * 86400000);
  while ([0, 6].includes(next.getUTCDay()))
    next.setUTCDate(next.getUTCDate() + 1);
  const day = next.toISOString().slice(0, 10);
  const input = {
    startIso: day + "T09:00:00+05:30",
    endIso: day + "T17:00:00+05:30",
    timezone: "Asia/Kolkata",
    durationMinutes: 30,
    attendeeEmails: ["dev@example.org", "DEV@example.org"],
  };
  const result = await createCalendarTools(owner).findTeamSlots.execute!(
    input,
    {} as never,
  );
  expect(result).toMatchObject({ success: true, unknown: [] });
  expect(result).toHaveProperty("slots.length", 16);
  expect(freebusy.mock.calls[0][0].requestBody.items).toEqual([
    { id: "primary" },
    { id: "dev@example.org" },
  ]);
});
