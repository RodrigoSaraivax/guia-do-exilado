-- The list sorts by newest: lets it stop after LIST_MAX rows instead of reading every ad.
CREATE INDEX IF NOT EXISTS services_recent ON services(league, kind, created_at DESC);
