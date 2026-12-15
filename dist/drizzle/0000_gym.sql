CREATE TABLE members (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE COLLATE NOCASE NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','member')),
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  vault TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  photo TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX single_gym_owner ON members(role) WHERE role='owner';
--> statement-breakpoint
CREATE TABLE sessions (
  digest TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX sessions_by_member ON sessions(member_id);
--> statement-breakpoint
CREATE INDEX sessions_by_expiry ON sessions(expires_at);
--> statement-breakpoint
CREATE TABLE login_limits (
  subject TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  until_time INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX limits_by_expiry ON login_limits(until_time);
