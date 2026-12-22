import { ensureTopic, getPersistentChannelState, savePersistentChannelState } from "../telegram/topics.js";
import { getLatestLogs } from "../sunlog/channels.js";
import { formatLog } from "./logFormatter.js";
import { recordXpLog } from "./xpTracker.js";
import { config } from "../config.js";

export async function initializeBot({
    db,
    sunlog,
    telegram,
    chatId
}) {
    console.log("[INIT] Fetching channels...");

    const result = await sunlog.getChannels();
    const channels = result.channels || [];

    console.log(`[INIT] Found ${channels.length} channels.`);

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

        const isXpChannel = /token\s*xp|\bxp\b/i.test(
            channel.channel + " " + channel.label
        );

        const persistent = getPersistentChannelState(
            channel.channel
        );

        const alreadyInitialized =
            Boolean(saved.initialized) ||
            Boolean(persistent.initialized);

        // Restore initialization state if SQLite was deleted.
        if (alreadyInitialized && !saved.initialized) {
            console.log(
                `[INIT] Restoring initialized state: ${channel.channel}`
            );

            db.markInitialized(channel.channel);

            const latest = await getLatestLogs(
                sunlog,
                channel.channel,
                1
            );

            if (latest.length > 0) {
                const newestLog = latest[0];

                db.setCursor(
                    channel.channel,
                    newestLog.ts,
                    newestLog.id
                );
            } else {
                db.setCursor(
                    channel.channel,
                    Math.floor(Date.now() / 1000),
                    null
                );
            }
        }

        // Skip all historical initialization for existing channels.
        if (alreadyInitialized) {
            console.log(
                `[INIT] Already initialized, skipping historical logs: ${channel.channel}`
            );

            continue;
        }

        // One-time XP backfill for genuinely new channels.
        const xpBackfillKey =
            `xp_backfill_complete:${channel.channel}`;

        if (
            isXpChannel &&
            db.getSetting(xpBackfillKey) !== "1"
        ) {
            const recentXpLogs = await getLatestLogs(
                sunlog,
                channel.channel,
                500
            );

            for (const log of recentXpLogs) {
                recordXpLog(db, channel.channel, log);
            }

            db.setSetting(xpBackfillKey, "1");

            console.log(
                `[XP] Imported ${recentXpLogs.length} recent logs from ${channel.channel}.`
            );
        }

        const INIT_LOG_COUNT = process.env.INIT_LOG_COUNT;

        const latestLogs = await getLatestLogs(
            sunlog,
            channel.channel,
            INIT_LOG_COUNT
        );

        if (latestLogs.length > 0) {
            const logsToSend = [...latestLogs].reverse();

            if (config.testingMode) {

                console.log(
                    `[INIT] TESTING MODE: Batching logs in groups of 10.`
                );

                const BATCH_SIZE = process.env.BATCH_SIZE;
                let batch = [];

                const flushBatch = async () => {
                    if (batch.length === 0) return;

                    const currentBatch = batch;
                    batch = [];

                    const combinedMessage = currentBatch
                        .map(log => formatLog(channel, log))
                        .join("\n\n──────────────\n\n");

                    // Send the combined logs.
                    await telegram.sendLog(
                        chatId,
                        topicId,
                        combinedMessage
                    );

                    // Only mark logs as sent after successful delivery.
                    for (const log of currentBatch) {
                        db.markLogSent(
                            channel.channel,
                            log.id
                        );

                        db.setCursor(
                            channel.channel,
                            log.ts,
                            log.id
                        );
                    }

                    console.log(
                        `[INIT] Batch delivered: ${currentBatch.length} logs`
                    );
                };

                for (const log of logsToSend) {
                    const status = db.getLogStatus(
                        channel.channel,
                        log.id
                    );

                    if (status === "sent") {
                        continue;
                    }

                    db.addPendingLog(
                        channel.channel,
                        log.id
                    );

                    batch.push(log);

                    if (batch.length >= BATCH_SIZE) {
                        await flushBatch();
                    }
                }

                // Send remaining logs (if fewer than 10).
                await flushBatch();

            } else {

                // ORIGINAL PRODUCTION BEHAVIOR.
                // Each log is sent individually.

                for (const log of logsToSend) {
                    const status = db.getLogStatus(
                        channel.channel,
                        log.id
                    );

                    if (status === "sent") {
                        continue;
                    }

                    db.addPendingLog(
                        channel.channel,
                        log.id
                    );

                    await telegram.sendLog(
                        chatId,
                        topicId,
                        formatLog(channel, log)
                    );

                    db.markLogSent(
                        channel.channel,
                        log.id
                    );

                    db.setCursor(
                        channel.channel,
                        log.ts,
                        log.id
                    );
                }
            }

            console.log(
                `[INIT] ${latestLogs.length} latest logs processed: ${channel.channel}`
            );

        } else {
            db.setCursor(
                channel.channel,
                Math.floor(Date.now() / 1000),
                null
            );

            console.log(
                `[INIT] No existing logs: ${channel.channel}`
            );
        }

        // Save initialization permanently.
        db.markInitialized(channel.channel);

        savePersistentChannelState(channel.channel, {
            initialized: true,
            topic_id: topicId
        });
    }

    db.addActivity(
        "initialization_completed",
        `Processed ${channels.length} accessible channels`
    );

    console.log("[INIT] Initialization finished.");
}
