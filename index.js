import { config } from "./src/config.js";
import { initializeDatabase } from "./src/database/index.js";
import { SunlogClient } from "./src/sunlog/client.js";
import { TelegramClient } from "./src/telegram/client.js";
import { initializeBot } from "./src/services/initialization.js";
import { startLogMonitor } from "./src/services/logMonitor.js";
import { startCommands } from "./src/telegram/commands.js";
import { sendApiUsageReport } from "./src/services/apiUsageReport.js";
import { sendXpReport } from "./src/services/xpReport.js";

async function main() {
    console.log("================================");
    console.log("       SUNLOG TELEGRAM BOT");
    console.log("================================");

    const db = await initializeDatabase();
    const sunlog = new SunlogClient(config.sunlogKey);
    const telegram = new TelegramClient(config.telegramToken);

    console.log("[START] Checking Telegram connection...");
    const botInfo = await telegram.getMe();
    console.log(`[TELEGRAM] Connected as @${botInfo.username}`);

    // getUpdates cannot be used while a webhook is configured.
    await telegram.deleteWebhook();
    console.log("[TELEGRAM] Webhook cleared; long polling is ready.");

    console.log("[START] Checking Sunlog API key...");
    const account = await sunlog.getMe();
    console.log(`[SUNLOG] Connected as ${account.name}`);

    await initializeBot({
        db,
        sunlog,
        telegram,
        chatId: config.telegramChatId
    });

    console.log("[START] Initialization complete.");
    console.log(`[MONITOR] Polling every ${config.pollInterval / 1000} seconds.`);

    // Both services run continuously. Promise.all rejects if either service exits.
    const onXpReport = () => sendXpReport({
        db,
        telegram,
        chatId: config.telegramChatId,
        announcementTopicId: config.announcementTopicId
    });

    await Promise.all([
        startLogMonitor({
            db,
            sunlog,
            telegram,
            chatId: config.telegramChatId,
            interval: config.pollInterval,
            onPollComplete: () => sendApiUsageReport({
                db,
                sunlog,
                telegram,
                chatId: config.telegramChatId,
                announcementTopicId: config.announcementTopicId
            }),
            onXpReport
        }),
        startCommands({
            db,
            telegram,
            chatId: config.telegramChatId,
            announcementTopicId: config.announcementTopicId,
            onXpReport
        })
    ]);
}

main().catch(error => {
    console.error("[FATAL]", error);
    process.exit(1);
});
