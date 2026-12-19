-- Run once before publishing the Worker that deletes ad cards and lets /conferir take over an unverified link.
ALTER TABLE services ADD COLUMN post_channel TEXT;
ALTER TABLE services ADD COLUMN post_message TEXT;
ALTER TABLE verify_codes ADD COLUMN claimant_id TEXT;
ALTER TABLE verify_codes ADD COLUMN account TEXT;
CREATE INDEX IF NOT EXISTS vouches_recent ON vouches(provider_id, created_at);
