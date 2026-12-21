import { ensureTopic } from "../telegram/topics.js";
import { getLatestLog } from "../sunlog/channels.js";
import { formatLog } from "./logFormatter.js";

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

        if (saved.initialized) {
            console.log(`[INIT] Already initialized: ${channel.channel}`);
            continue;
        }

        const latest = await getLatestLog(sunlog, channel.channel);

        if (latest) {
            const status = db.getLogStatus(channel.channel, latest.id);

            if (status !== "sent") {
                db.addPendingLog(channel.channel, latest.id);

                await telegram.sendLog(
                    chatId,
                    topicId,
                    formatLog(channel, latest)
                );

                db.markLogSent(channel.channel, latest.id);
            }

            db.setCursor(channel.channel, latest.ts, latest.id);

            console.log(`[INIT] Latest log delivered/confirmed: ${channel.channel}`);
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
