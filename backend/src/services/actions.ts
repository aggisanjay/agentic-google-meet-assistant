import { getPool } from "../db/pool.js";
import {
  cancelMeeting,
  createMeeting,
  rescheduleMeeting,
} from "./calendar.service.js";
import { sendMail } from "./gmail.js";
import { PlanningError } from "./planning.js";
import {
  checkSlot,
  draftSchema,
  prepare,
  type Draft,
  type Reviewed,
} from "./proposals.js";

const fields =
  "id,payload,status,created_at,run_at,approved_at,started_at,finished_at,expires_at,outcome";

export async function propose(user: string, draft: Draft) {
  const payload = await prepare(user, draftSchema.parse(draft));
  const delivery = payload.kind === "email" ? payload.sendAt : undefined;
  const { rows } = await getPool().query(
    "INSERT INTO assistant_actions(owner,payload,run_at) VALUES ($1,$2,coalesce($3::timestamptz,now())) RETURNING " +
      fields,
    [user, JSON.stringify(payload), delivery ?? null],
  );
  return rows[0];
}

export async function history(user: string) {
  const { rows } = await getPool().query(
    "SELECT " +
      fields +
      " FROM assistant_actions WHERE owner=$1 ORDER BY (status IN ('pending','running','queued')) DESC,created_at DESC LIMIT 100",
    [user],
  );
  return rows;
}

export async function decide(
  user: string,
  id: string,
  decision: "approve" | "reject",
) {
  const approve = decision === "approve";
  const { rows } = await getPool().query(
    "UPDATE assistant_actions SET " +
      (approve
        ? "status='queued',approved_at=now()"
        : "status='rejected',finished_at=now()") +
      " WHERE owner=$1 AND id=$2 AND ((status='pending' AND expires_at > now())" +
      (approve ? "" : " OR status='queued'") +
      ") RETURNING " +
      fields,
    [user, id],
  );
  return rows[0];
}

type Job = { id: string; owner: string; payload: Reviewed };
export async function executeApproved({ id, owner, payload }: Job) {
  if (payload.kind === "email") {
    if (payload.sendAt && Date.parse(payload.sendAt) < Date.now() - 15 * 60000)
      throw new PlanningError("Delivery window missed. Review a new message.");
    return sendMail(owner, payload);
  }
  if (payload.kind === "cancel") {
    await cancelMeeting({
      authUserId: owner,
      eventId: payload.eventId,
      etag: payload.etag,
    });
    return { cancelled: true };
  }
  const unknown = await checkSlot(owner, payload);
  if (unknown.some((email) => !payload.unknown.includes(email)))
    throw new PlanningError("Guest visibility changed. Check the time again.");
  const result =
    payload.kind === "create"
      ? await createMeeting({
          ...payload,
          authUserId: owner,
          idempotencyKey: id,
        })
      : await rescheduleMeeting({ ...payload, authUserId: owner });
  return {
    eventId: result.id,
    htmlLink: result.htmlLink,
    meetLink: result.meetLink,
  };
}

export async function processNext(execute = executeApproved) {
  const db = getPool();
  const { rows } = await db.query<Job>(`
    UPDATE assistant_actions a SET status='running',started_at=now()
    WHERE id = (
      SELECT q.id FROM assistant_actions q
       WHERE q.status='queued' AND q.approved_at IS NOT NULL AND q.run_at<=now()
         AND NOT EXISTS (SELECT 1 FROM assistant_actions r WHERE r.owner=q.owner AND r.status='running')
       ORDER BY q.run_at, q.id LIMIT 1 FOR UPDATE SKIP LOCKED
    ) RETURNING a.id,a.owner,a.payload`);
  if (!rows.length) return false;
  const job = rows[0];
  let outcome: object, status: string;
  try {
    outcome = await execute(job);
    status = "completed";
  } catch (err) {
    status = "failed";
    const email = job.payload.kind === "email";
    const code = (err as { code?: number })?.code;
    const error =
      err instanceof PlanningError
        ? err.message
        : code === 412
          ? "The event changed after review. Refresh it and try again."
          : code === 401 || code === 403
            ? email
              ? "Check Gmail send permission and reconnect Google."
              : "Reconnect Google Calendar and check permissions."
            : "Could not verify completion. Check " +
              (email ? "Gmail Sent" : "Google Calendar") +
              " before trying again.";
    outcome = { error };
  }
  await db.query(
    "UPDATE assistant_actions SET status=$2,outcome=$3,finished_at=now() WHERE id=$1 AND status='running'",
    [job.id, status, JSON.stringify(outcome)],
  );
  return true;
}

export async function expireOldJobs() {
  // A crash after a provider write leaves an ambiguous outcome. Never replay it blindly.
  await getPool().query(`UPDATE assistant_actions SET
    status=CASE WHEN status='pending' THEN 'expired' ELSE 'failed' END,
    outcome=CASE WHEN status='pending' THEN NULL ELSE '{"error":"Execution interrupted. Check Google before trying again."}'::jsonb END,
    finished_at=now()
    WHERE (status='pending' AND expires_at<=now())
       OR (status='running' AND started_at<now()-interval '5 minutes')
       OR (status='queued' AND run_at<now()-interval '45 minutes')`);
}

export function startWorker() {
  let active = false;
  const tick = async () => {
    if (active) return;
    active = true;
    try {
      await expireOldJobs();
      for (let n = 0; n < 10; n++) if (!(await processNext())) break;
    } catch (err) {
      // Another instance may have won the one-running-job-per-owner constraint.
      if ((err as { code?: string }).code !== "23505")
        console.error(
          "Assistant worker paused. Check database connectivity and migrations.",
        );
    } finally {
      active = false;
    }
  };
  void tick();
  return setInterval(tick, 3000).unref();
}
