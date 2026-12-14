CREATE TABLE IF NOT EXISTS assistant_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner TEXT NOT NULL REFERENCES users(auth_user_id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','queued','running','completed','failed','expired','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '30 minutes',
  run_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  outcome JSONB,
  CHECK (status NOT IN ('queued','running','completed') OR approved_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS actions_owner_time ON assistant_actions(owner,created_at DESC);
CREATE INDEX IF NOT EXISTS actions_queue ON assistant_actions(run_at) WHERE status = 'queued';
CREATE UNIQUE INDEX IF NOT EXISTS actions_one_running_per_owner
  ON assistant_actions(owner) WHERE status = 'running';
