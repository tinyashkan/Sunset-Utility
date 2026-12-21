export const schema = `
CREATE TABLE IF NOT EXISTS channels (
    channel TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    type TEXT,
    topic_id INTEGER,
    last_ts INTEGER,
    last_id TEXT,
    initialized INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS processed_logs (
    channel TEXT NOT NULL,
    log_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    sent_at INTEGER,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (channel, log_id)
);

CREATE INDEX IF NOT EXISTS idx_processed_status
ON processed_logs(status);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event TEXT NOT NULL,
    details TEXT,
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activity_created
ON activity(created_at);

CREATE TABLE IF NOT EXISTS xp_players (
    player_name TEXT PRIMARY KEY COLLATE NOCASE,
    steam_id TEXT,
    character_id TEXT,
    first_seen_ts INTEGER NOT NULL,
    last_seen_ts INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS xp_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_channel TEXT NOT NULL,
    source_log_id TEXT NOT NULL,
    player_name TEXT NOT NULL,
    amount INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    reason TEXT,
    tehran_date TEXT NOT NULL,
    tehran_time TEXT NOT NULL,
    event_ts INTEGER NOT NULL,
    UNIQUE(source_channel, source_log_id)
);

CREATE INDEX IF NOT EXISTS idx_xp_entries_event_ts
ON xp_entries(event_ts);
`;
