import initSqlJs from "sql.js";
import {
    existsSync,
    mkdirSync,
    readFileSync,
    writeFileSync,
    renameSync
} from "node:fs";
import { dirname } from "node:path";
import { createRequire } from "node:module";

import { config } from "../config.js";
import { schema } from "./schema.js";

const require = createRequire(import.meta.url);
const wasmPath = require.resolve("sql.js/dist/sql-wasm.wasm");

let database;

function saveDatabase() {
    const temporaryPath = `${config.databasePath}.tmp`;
    const data = database.export();

    writeFileSync(temporaryPath, Buffer.from(data));
    renameSync(temporaryPath, config.databasePath);
}

function execute(sql, params = []) {
    database.run(sql, params);
    saveDatabase();
}

function queryAll(sql, params = []) {
    const statement = database.prepare(sql);
    statement.bind(params);

    const rows = [];

    while (statement.step()) {
        rows.push(statement.getAsObject());
    }

    statement.free();
    return rows;
}

function queryOne(sql, params = []) {
    return queryAll(sql, params)[0] ?? null;
}

export async function initializeDatabase() {
    mkdirSync(dirname(config.databasePath), { recursive: true });

    const SQL = await initSqlJs({
        locateFile: () => wasmPath
    });

    const existing = existsSync(config.databasePath)
        ? readFileSync(config.databasePath)
        : null;

    database = existing
        ? new SQL.Database(existing)
        : new SQL.Database();

    database.run("PRAGMA foreign_keys = ON");
    database.exec(schema);
    saveDatabase();

    console.log(`[DATABASE] Ready: ${config.databasePath}`);

    return {
        getChannel(channel) {
            return queryOne(
                "SELECT * FROM channels WHERE channel = ?",
                [channel]
            );
        },

        getChannels() {
            return queryAll(
                "SELECT * FROM channels WHERE active = 1 ORDER BY channel"
            );
        },

        deactivateAllChannels() {
            execute("UPDATE channels SET active = 0");
        },

        upsertChannel(channel, label, type) {
            const now = Math.floor(Date.now() / 1000);

            execute(`
                INSERT INTO channels (
                    channel, label, type, active, created_at, updated_at
                )
                VALUES (?, ?, ?, 1, ?, ?)
                ON CONFLICT(channel) DO UPDATE SET
                    label = excluded.label,
                    type = excluded.type,
                    active = 1,
                    updated_at = excluded.updated_at
            `, [channel, label, type, now, now]);
        },

        setTopicId(channel, topicId) {
            execute(`
                UPDATE channels
                SET topic_id = ?, updated_at = ?
                WHERE channel = ?
            `, [topicId, Math.floor(Date.now() / 1000), channel]);
        },

        markInitialized(channel) {
            execute(`
                UPDATE channels
                SET initialized = 1, updated_at = ?
                WHERE channel = ?
            `, [Math.floor(Date.now() / 1000), channel]);
        },

        setCursor(channel, timestamp, logId) {
            execute(`
                UPDATE channels
                SET last_ts = ?, last_id = ?, updated_at = ?
                WHERE channel = ?
            `, [timestamp, logId === null ? null : String(logId),
                Math.floor(Date.now() / 1000), channel]);
        },

        getLogStatus(channel, logId) {
            const row = queryOne(`
                SELECT status FROM processed_logs
                WHERE channel = ? AND log_id = ?
            `, [channel, String(logId)]);

            return row?.status ?? null;
        },

        addPendingLog(channel, logId) {
            execute(`
                INSERT OR IGNORE INTO processed_logs (
                    channel, log_id, status, created_at
                )
                VALUES (?, ?, 'pending', ?)
            `, [channel, String(logId), Math.floor(Date.now() / 1000)]);
        },

        markLogSent(channel, logId) {
            execute(`
                UPDATE processed_logs
                SET status = 'sent', sent_at = ?
                WHERE channel = ? AND log_id = ?
            `, [Math.floor(Date.now() / 1000), channel, String(logId)]);
        },

        setSetting(key, value) {
            execute(`
                INSERT INTO settings (key, value, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET
                    value = excluded.value,
                    updated_at = excluded.updated_at
            `, [key, String(value), Math.floor(Date.now() / 1000)]);
        },

        getSetting(key) {
            return queryOne(
                "SELECT value FROM settings WHERE key = ?",
                [key]
            )?.value ?? null;
        },

        addActivity(event, details = "") {
            execute(`
                INSERT INTO activity (event, details, created_at)
                VALUES (?, ?, ?)
            `, [event, details, Math.floor(Date.now() / 1000)]);
        },

        recordXpEntry(entry) {
            const existing = queryOne(`
                SELECT id FROM xp_entries
                WHERE source_channel = ? AND source_log_id = ?
            `, [entry.channel, String(entry.logId)]);

            if (existing) return false;

            execute(`
                INSERT INTO xp_players (
                    player_name, steam_id, character_id, first_seen_ts, last_seen_ts
                ) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(player_name) DO UPDATE SET
                    steam_id = excluded.steam_id,
                    character_id = excluded.character_id,
                    last_seen_ts = excluded.last_seen_ts
            `, [
                entry.playerName, entry.steamId, entry.characterId,
                entry.eventTs, entry.eventTs
            ]);

            execute(`
                INSERT OR IGNORE INTO xp_entries (
                    source_channel, source_log_id, player_name, amount,
                    event_type, reason, tehran_date, tehran_time, event_ts
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [
                entry.channel, String(entry.logId), entry.playerName,
                entry.amount, entry.eventType, entry.reason,
                entry.tehranDate, entry.tehranTime, entry.eventTs
            ]);
            return true;
        },

        getXpReportRows(sinceTs) {
            return queryAll(`
                SELECT event_type, player_name,
                       SUM(amount) AS total_amount,
                       COUNT(*) AS entries
                FROM xp_entries
                WHERE event_ts >= ?
                GROUP BY event_type, player_name
                ORDER BY event_type, total_amount DESC, player_name
            `, [sinceTs]);
        },

        getXpPlayerCount() {
            return queryOne("SELECT COUNT(*) AS count FROM xp_players")?.count ?? 0;
        },

        getStats() {
            return queryOne(`
                SELECT
                    (SELECT COUNT(*) FROM channels WHERE active = 1)
                        AS channels,
                    (SELECT COUNT(*) FROM channels
                        WHERE active = 1 AND initialized = 1)
                        AS initialized,
                    (SELECT COUNT(*) FROM processed_logs
                        WHERE status = 'sent')
                        AS sent_logs,
                    (SELECT COUNT(*) FROM processed_logs
                        WHERE status = 'pending')
                        AS pending_logs
            `);
        }
    };
}
