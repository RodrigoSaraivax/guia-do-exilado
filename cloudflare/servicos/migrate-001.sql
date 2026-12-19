ALTER TABLE users ADD COLUMN rep_total INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN rep_good INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN rep_sum INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS vouches_voter ON vouches(provider_id, voter_id, created_at);
CREATE INDEX IF NOT EXISTS vouches_by ON vouches(voter_id);
CREATE INDEX IF NOT EXISTS oauth_states_created ON oauth_states(created_at);
UPDATE users SET (rep_total, rep_good, rep_sum) = (SELECT COUNT(*), COALESCE(SUM(v.stars >= 4), 0), COALESCE(SUM(v.stars), 0) FROM vouches v WHERE v.provider_id = users.discord_id AND v.request_id = (SELECT w.request_id FROM vouches w WHERE w.provider_id = v.provider_id AND w.voter_id = v.voter_id ORDER BY w.created_at DESC, w.request_id DESC LIMIT 1));
