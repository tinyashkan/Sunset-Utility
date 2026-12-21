import { setTimeout as sleep } from "node:timers/promises";
import { getNewLogs } from "../sunlog/channels.js";
import { formatLog } from "./logFormatter.js";
import { recordXpLog } from "./xpTracker.js";

function compareIds(a, b) {
    const left = String(a);
    const right = String(b);

    // Sunlog examples use numeric IDs. Compare numerically when possible.
    if (/^\d+$/.test(left) && /^\d+$/.test(right)) {
        const x = BigInt(left);
        const y = BigInt(right);
        return x < y ? -1 : x > y ? 1 : 0;
    }

    return left.localeCompare(right);
}

function compareLogs(a, b) {
    if (a.log.ts !== b.log.ts) {
        return a.log.ts - b.log.ts;
    }

    const idOrder = compareIds(a.log.id, b.log.id);

    if (idOrder !== 0) return idOrder;

    return a.channel.channel.localeCompare(b.channel.channel);
}

function isAfterCursor(log, channel) {
    if (channel.last_ts === null || channel.last_ts === undefined) {
        return true;
    }

    if (log.ts > channel.last_ts) return true;
    if (log.ts < channel.last_ts) return false;

    // /v1/logs?from= includes the timestamp itself. Compare IDs as well
    // so old logs from the same second as the saved cursor are skipped.
    if (channel.last_id === null || channel.last_id === undefined) {
        return true;
    }

    return compareIds(log.id, channel.last_id) > 0;
}

export async function pollOnce({ db, sunlog, telegram, chatId }) {
    const channels = db.getChannels();
    const collected = [];

    console.log(`[MONITOR] Checking ${channels.length} channels...`);

    // Fetch channels sequentially to keep API usage predictable.
    for (const channel of channels) {
        try {
            const logs = await getNewLogs(
                sunlog,
                channel.channel,
                channel.last_ts
            );

            for (const log of logs) {
                if (isAfterCursor(log, channel)) {
                    collected.push({ channel, log });
                }
            }

            console.log(
                `[MONITOR] ${channel.channel}: ${logs.length} fetched, ` +
                `${logs.filter(log => isAfterCursor(log, channel)).length} new`
            );
        } catch (error) {
            console.error(
                `[MONITOR] Fetch failed for ${channel.channel}: ${error.message}`
            );

            db.addActivity(
                "channel_fetch_error",
                `${channel.channel}: ${error.message}`
            );

            if (error.message.includes("SUNLOG_DAILY_LIMIT")) {
                throw error;
            }
        }
    }

    collected.sort(compareLogs);

    console.log(`[MONITOR] ${collected.length} new logs to deliver.`);

    let delivered = 0;
    let duplicates = 0;

    for (const item of collected) {
        const { channel, log } = item;

        if (/token\s*xp|xp/i.test(channel.channel + " " + channel.label)) {
            recordXpLog(db, channel.channel, log);
        }

        const status = db.getLogStatus(channel.channel, log.id);

        if (status === "sent") {
            duplicates++;
            db.setCursor(channel.channel, log.ts, log.id);
            continue;
        }

        db.addPendingLog(channel.channel, log.id);

        // A pending log is retried on later cycles if sending fails.
        await telegram.sendLog(
            chatId,
            channel.topic_id,
            formatLog(channel, log)
        );

        // Only record successful delivery after Telegram confirms it.
        db.markLogSent(channel.channel, log.id);
        db.setCursor(channel.channel, log.ts, log.id);

        delivered++;

        console.log(
            `[MONITOR] Sent ${channel.channel} / ${log.id}`
        );
    }

    db.addActivity(
        "poll_completed",
        `Fetched ${collected.length}; delivered ${delivered}; duplicates ${duplicates}`
    );

    console.log(
        `[MONITOR] Complete. Delivered: ${delivered}; duplicates: ${duplicates}.`
    );

    return { fetched: collected.length, delivered, duplicates };
}

export async function startLogMonitor({
    db,
    sunlog,
    telegram,
    chatId,
    interval,
    onPollComplete,
    onXpReport
}) {
    console.log("[MONITOR] Service started.");

    while (true) {
        try {
            await pollOnce({ db, sunlog, telegram, chatId });
        } catch (error) {
            console.error(`[MONITOR] Poll failed: ${error.message}`);

            db.addActivity("poll_error", error.message);
        }

        // Run the recurring report once after every polling attempt.
        if (onPollComplete) {
            try {
                await onPollComplete();
            } catch (error) {
                console.error(`[REPORT] API usage report failed: ${error.message}`);
                db.addActivity("api_usage_report_error", error.message);
            }
        }

        // Send one automatic XP report per elapsed hour. Persist the timestamp
        // so restarts do not immediately send duplicate scheduled reports.
        const lastXpReport = Number(db.getSetting("xp_last_hourly_report_at") || 0);
        const now = Math.floor(Date.now() / 1000);
        if (!lastXpReport) {
            db.setSetting("xp_last_hourly_report_at", now);
        } else if (now - lastXpReport >= 3600) {
            try {
                await onXpReport?.();
                db.setSetting("xp_last_hourly_report_at", now);
            } catch (error) {
                console.error(`[XP REPORT] Scheduled report failed: ${error.message}`);
                db.addActivity("xp_report_error", error.message);
            }
        }

        // Wait after the previous polling cycle has completed.
        await sleep(interval);
    }
}
