ALTER TABLE members ADD COLUMN verifier INTEGER NOT NULL DEFAULT 1;
ALTER TABLE gym_google ADD COLUMN alert_attempts INTEGER NOT NULL DEFAULT 0;
CREATE TABLE bootstrap (singleton INTEGER PRIMARY KEY CHECK(singleton=1), closed_at INTEGER NOT NULL);
INSERT INTO bootstrap SELECT 1,created_at FROM members WHERE role='owner';
CREATE TRIGGER seal_setup AFTER INSERT ON members WHEN NEW.role='owner'
BEGIN
 INSERT INTO bootstrap VALUES (1,NEW.created_at);
END;
CREATE INDEX challenges_by_member ON gym_google_challenges(member_id);
