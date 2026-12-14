type SessionSdk = {
  getSessionToken(): string;
  isSessionTokenExpired(token: string): boolean;
  refresh(): Promise<{ ok: boolean }>;
};

export class SessionExpired extends Error {
  constructor() {
    super("Your session has expired. Please sign in again.");
  }
}

// Only the backend authenticates a JWT. This comparison prevents an old tab
// from replaying an action as a different user after a sign-in in another tab.
function sameUser(before: string, after: string) {
  if (before === after) return true;
  function identity(token: string) {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { sub, iss } = JSON.parse(atob(payload));
    return typeof sub === "string" && sub ? JSON.stringify([iss, sub]) : null;
  }
  try {
    const user = identity(before);
    return !!user && user === identity(after);
  } catch {
    return false;
  }
}

export function sessionRequests(sdk: SessionSdk) {
  let pending: Promise<void> | undefined;

  async function renew() {
    // Review polling, calendar status and history often start together.
    pending ??= sdk
      .refresh()
      .then((result) => {
        if (!result.ok) throw new SessionExpired();
      })
      .finally(() => {
        pending = undefined;
      });
    return pending;
  }

  return async function withSession(
    token: string,
    send: (bearer: string) => Promise<Response>,
  ): Promise<Response> {
    function current() {
      const stored = sdk.getSessionToken();
      if (!stored || !sameUser(token, stored)) throw new SessionExpired();
      return stored;
    }
    // The browser may have already removed an expired cookie while the
    // dashboard was idle. A refresh token can still restore this session.
    let bearer = sdk.getSessionToken();
    if (bearer && !sameUser(token, bearer)) throw new SessionExpired();
    let refreshed = false;
    if (!bearer || sdk.isSessionTokenExpired(bearer)) {
      await renew();
      refreshed = true;
      bearer = current();
      if (sdk.isSessionTokenExpired(bearer)) throw new SessionExpired();
    }
    const res = await send(bearer);
    if (res.status !== 401) return res;

    // Only a rejection from requireSession is safe to replay. An upstream
    // calendar error, interrupted stream or network timeout must not replay.
    const reason = await res
      .clone()
      .json()
      .catch(() => null);
    if (
      reason?.code !== "SESSION_EXPIRED" &&
      reason?.error !== "session expired"
    ) {
      return res;
    }
    if (refreshed) throw new SessionExpired();
    const stored = sdk.getSessionToken();
    if (!stored || stored === bearer) await renew();
    const next = current();
    if (next === bearer || sdk.isSessionTokenExpired(next))
      throw new SessionExpired();
    const retry = await send(next);
    if (retry.status === 401) throw new SessionExpired();
    return retry;
  };
}
