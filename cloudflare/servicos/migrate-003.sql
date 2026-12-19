-- Services v2: three kinds of ads (service, sell, buy), numeric price with currency, quantity, schedule.
-- Run once on a database made before this change. It deletes all ads (only test data existed) and the requests without a vouch;
-- vouched requests stay because vouches point to them, so reputation is kept.
DELETE FROM services;
DELETE FROM requests WHERE id NOT IN (SELECT request_id FROM vouches);
ALTER TABLE services ADD COLUMN kind TEXT NOT NULL DEFAULT 'service';
ALTER TABLE services ADD COLUMN amount REAL;
ALTER TABLE services ADD COLUMN currency TEXT;
ALTER TABLE services ADD COLUMN qty INTEGER;
ALTER TABLE services ADD COLUMN min_qty INTEGER;
ALTER TABLE services ADD COLUMN eta TEXT;
ALTER TABLE services ADD COLUMN needs TEXT;
ALTER TABLE services ADD COLUMN days INTEGER;
ALTER TABLE services ADD COLUMN from_min INTEGER;
ALTER TABLE services ADD COLUMN to_min INTEGER;
ALTER TABLE services ADD COLUMN tz INTEGER;
ALTER TABLE requests ADD COLUMN qty INTEGER;
DROP INDEX IF EXISTS services_list;
CREATE INDEX IF NOT EXISTS services_list ON services(league, kind, expires_at);
