import { ensureTopic } from "../telegram/topics.js";
import { getLatestLogs } from "../sunlog/channels.js";
import { formatLog } from "./logFormatter.js";
import { recordXpLog } from "./xpTracker.js";

export async function initializeBot({ db, sunlog, telegram, chatId }) {
    console.log("[INIT] Fetching channels...");

    const result = await sunlog.getChannels();
    const channels = result.channels || [];

    console.log(`[INIT] Found ${channels.length} channels.`);

    // Mark old channels inactive, then reactivate those returned by the API.
    db.deactivateAllChannels();

    for (const channel of channels) {
        db.upsertChannel(
            channel.channel,
            channel.label || channel.channel,
            channel.type || "unknown"
        );
    }

    for (const channel of channels) {
        console.log(`[INIT] Processing ${channel.channel}...`);

        const topicId = await ensureTopic({
            db,
            telegram,
            chatId,
            channel
        });

        const saved = db.getChannel(channel.channel);
        const isXpChannel = /token\s*xp|xp/i.test(
            channel.channel + " " + channel.label
        );

        // One-time import for an already-running bot's existing Token XP history.
        // The API supports up to 500 logs per request; the unique source log key
        // prevents duplicates if this overlaps with normal initialization.
        const xpBackfillKey = `xp_backfill_complete:${channel.channel}`;
        if (isXpChannel && db.getSetting(xpBackfillKey) !== "1") {
            const recentXpLogs = await getLatestLogs(sunlog, channel.channel, 500);
            for (const log of recentXpLogs) {
                recordXpLog(db, channel.channel, log);
            }
            db.setSetting(xpBackfillKey, "1");
            console.log(`[XP] Imported ${recentXpLogs.length} recent logs from ${channel.channel}.`);
        }

        if (saved.initialized) {
            console.log(`[INIT] Already initialized: ${channel.channel}`);
            continue;
        }

        const INIT_LOG_COUNT = 20;

        const latestLogs = await getLatestLogs(
            sunlog,
            channel.channel,
            INIT_LOG_COUNT
        );

        if (latestLogs.length > 0) {

            // API returns newest first, so reverse to send oldest first.
            const logsToSend = [...latestLogs].reverse();

            for (const log of logsToSend) {

                if (/token\s*xp|xp/i.test(channel.channel + " " + channel.label)) {
                    recordXpLog(db, channel.channel, log);
                }

                const status = db.getLogStatus(channel.channel, log.id);

                if (status === "sent") {
                    continue;
                }

                db.addPendingLog(channel.channel, log.id);

                await telegram.sendLog(
                    chatId,
                    topicId,
                    formatLog(channel, log)
                );

                db.markLogSent(channel.channel, log.id);

                db.setCursor(channel.channel, log.ts, log.id);
            }

            console.log(
                `[INIT] ${latestLogs.length} latest logs processed: ${channel.channel}`
            );

        } else {

            // Start from now if this channel has no existing logs.
            db.setCursor(
                channel.channel,
                Math.floor(Date.now() / 1000),
                null
            );

            console.log(`[INIT] No existing logs: ${channel.channel}`);
        }

        db.markInitialized(channel.channel);
    }

    db.addActivity(
        "initialization_completed",
        `Processed ${channels.length} accessible channels`
    );

    console.log("[INIT] Initialization finished.");
}
