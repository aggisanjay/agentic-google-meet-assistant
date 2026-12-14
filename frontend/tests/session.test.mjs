import assert from "node:assert/strict";
import test from "node:test";
import { sessionRequests, SessionExpired } from "../src/lib/session.ts";

const token = (sub, version) =>
  "header." +
  Buffer.from(JSON.stringify({ sub, iss: "test", version })).toString(
    "base64url",
  ) +
  ".signature";
const old = token("user", 1);
const fresh = token("user", 2);
const expired = () =>
  Response.json({ code: "SESSION_EXPIRED" }, { status: 401 });

function setup(stored = old, isExpired = false, renewTo = fresh) {
  let calls = 0;
  const send = sessionRequests({
    getSessionToken: () => stored,
    isSessionTokenExpired: (t) => isExpired && t === old,
    refresh: async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 1));
      stored = renewTo;
      return { ok: !!renewTo };
    },
  });
  return { send, calls: () => calls };
}

test("simultaneous expired Review, chat and history requests share one refresh", async () => {
  const client = setup(old, true);
  const responses = await Promise.all(
    [1, 2, 3].map(() =>
      client.send(old, async (bearer) => {
        assert.equal(bearer, fresh);
        return new Response("ok");
      }),
    ),
  );
  assert.equal(responses.length, 3);
  assert.equal(client.calls(), 1);
});

test("refresh once on a server-side expiration before starting a chat stream", async () => {
  const client = setup();
  const seen = [];
  const res = await client.send(old, async (bearer) => {
    seen.push(bearer);
    return bearer === old ? expired() : new Response("stream");
  });
  assert.equal(await res.text(), "stream");
  assert.deepEqual(seen, [old, fresh]);
  assert.equal(client.calls(), 1);
});

test("use the current token without another refresh", async () => {
  const client = setup(fresh);
  await client.send(old, async (t) => {
    assert.equal(t, fresh);
    return new Response();
  });
  assert.equal(client.calls(), 0);
});

test("a failed refresh and an account change cannot replay a write", async () => {
  for (const next of ["", token("another", 1)]) {
    const client = setup(old, true, next);
    await assert.rejects(
      client.send(old, () => assert.fail("sent request")),
      SessionExpired,
    );
    assert.equal(client.calls(), 1);
  }
});

test("an expired retry cannot start a refresh loop", async () => {
  const client = setup();
  await assert.rejects(client.send(old, expired), SessionExpired);
  assert.equal(client.calls(), 1);
});

test("no retry for a calendar 401, a network error or an upstream outage", async () => {
  const client = setup();
  for (const status of [401, 503]) {
    const res = await client.send(old, async () =>
      Response.json({ error: "calendar failure" }, { status }),
    );
    assert.equal(res.status, status);
    assert.equal((await res.json()).error, "calendar failure");
  }
  await assert.rejects(
    client.send(old, async () => {
      throw new Error("offline");
    }),
    /offline/,
  );
  assert.equal(client.calls(), 0);
});

test("refresh after a browser drops the expired cookie while idle", async () => {
  const client = setup("");
  await client.send(old, async (t) => {
    assert.equal(t, fresh);
    return new Response();
  });
  assert.equal(client.calls(), 1);
});
