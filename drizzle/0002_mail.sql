CREATE TABLE gym_mail_alerts (
  owner_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
  address_hash TEXT NOT NULL,
  consented INTEGER NOT NULL DEFAULT 0 CHECK (consented IN (0,1)),
  state TEXT NOT NULL DEFAULT 'off' CHECK (state IN ('off','confirm','on','failed')),
  last_action INTEGER NOT NULL DEFAULT 0
);
