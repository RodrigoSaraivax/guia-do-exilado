-- Indexes for /desligar and the daily cleanup of old requests.
CREATE INDEX IF NOT EXISTS requests_provider ON requests(provider_id);
CREATE INDEX IF NOT EXISTS requests_old ON requests(vouched, created_at);
