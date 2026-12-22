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

        resetChannelForTopicRecovery(channel, clearXpEntries = false) {
            let transactionStarted = false;
            const now = Math.floor(Date.now() / 1000);

            try {
                database.run("BEGIN TRANSACTION");
                transactionStarted = true;

                // Delete all processed logs for this channel.
                database.run(
                    "DELETE FROM processed_logs WHERE channel = ?",
                    [channel]
                );

                // Delete XP history only for the affected XP channel.
                if (clearXpEntries) {
                    database.run(
                        "DELETE FROM xp_entries WHERE source_channel = ?",
                        [channel]
                    );
                }

                // Remove the channel's one-time XP backfill flag.
                database.run(
                    "DELETE FROM settings WHERE key = ?",
                    [`xp_backfill_complete:${channel}`]
                );

                // Reset channel initialization and Telegram topic.
                database.run(`
                    UPDATE channels
                    SET
                        topic_id = NULL,
                        last_ts = NULL,
                        last_id = NULL,
                        initialized = 0,
                        active = 1,
                        created_at = ?,
                        updated_at = ?
                    WHERE channel = ?
                `, [now, now, channel]);

                database.run("COMMIT");
                transactionStarted = false;

                saveDatabase();

                console.log(
                    `[DATABASE] Reset completed for ${channel}`
                );

            } catch (error) {
                if (transactionStarted) {
                    database.run("ROLLBACK");
                }

                throw error;
            }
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
            execute(`
                INSERT INTO xp_entries (
                    source_channel,
                    player_name,
                    amount,
                    tehran_date,
                    tehran_time
                ) VALUES (?, ?, ?, ?, ?)
            `, [
                entry.channel,
                entry.playerName,
                entry.amount,
                entry.tehranDate,
                entry.tehranTime
            ]);

            return true;
        },

        getXpReportRows(
            startDate,
            startTime,
            endDate,
            endTime
        ) {
            const start = `${startDate} ${startTime}`;
            const end = `${endDate} ${endTime}`;

            return queryAll(`
                SELECT
                    player_name,
                    SUM(amount) AS total_amount,
                    COUNT(*) AS entries
                FROM xp_entries
                WHERE
                    (tehran_date || ' ' || tehran_time) >= ?
                    AND
                    (tehran_date || ' ' || tehran_time) < ?
                GROUP BY player_name
                ORDER BY total_amount DESC, player_name
            `, [start, end]);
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
