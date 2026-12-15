CREATE TABLE gym_google (
  subject TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','approved','denied')),
  member_id TEXT UNIQUE REFERENCES members(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  decided_by TEXT REFERENCES members(id),
  notified INTEGER NOT NULL DEFAULT 0,
  retry_at INTEGER NOT NULL DEFAULT 0,
  CHECK ((status='approved' AND member_id IS NOT NULL) OR (status!='approved' AND member_id IS NULL))
);
--> statement-breakpoint
CREATE INDEX gym_google_pending ON gym_google(status,created_at);
--> statement-breakpoint
CREATE TABLE gym_google_challenges (
  digest TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  member_id TEXT REFERENCES members(id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX gym_google_expiry ON gym_google_challenges(expires_at);
--> statement-breakpoint
CREATE TABLE gym_approval_inbox (
  owner_id TEXT PRIMARY KEY NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  email TEXT NOT NULL
);
