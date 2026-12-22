import { config } from "./src/config.js";
import { initializeDatabase } from "./src/database/index.js";
import { SunlogClient } from "./src/sunlog/client.js";
import { TelegramClient } from "./src/telegram/client.js";

import { initializeBot } from "./src/services/initialization.js";
import { startLogMonitor } from "./src/services/logMonitor.js";
import { startCommands } from "./src/telegram/commands.js";

import { sendApiUsageReport } from "./src/services/apiUsageReport.js";
import { sendXpReport, startDailyXpReport, startWeeklyXpReport } from "./src/services/xpReport.js";

async function main() {
    console.log("================================");
    console.log("       SUNLOG TELEGRAM BOT");
    console.log("================================");

    const db = await initializeDatabase();

    const sunlog = new SunlogClient(config.sunlogKey);
    const telegram = new TelegramClient(config.telegramToken);

    console.log("[START] Checking Telegram connection...");

    const botInfo = await telegram.getMe();

    console.log(
        `[TELEGRAM] Connected as @${botInfo.username}`
    );

    await telegram.deleteWebhook();

    console.log(
        "[TELEGRAM] Webhook cleared; long polling is ready."
    );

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

    console.log(
        `[MONITOR] Polling every ${config.pollInterval / 1000} seconds.`
    );

    // Manual XP report callback.
    const onXpReport = (range = {}, targetChatId) =>
    sendXpReport({
        db,
        telegram,
        chatId: targetChatId,
        ...range
    });

    // Start all background services.
    await Promise.all([

        // Log monitoring and API usage reporting.
        startLogMonitor({
            db,
            sunlog,
            telegram,
            chatId: config.telegramChatId,
            interval: config.pollInterval
        }),

        // Telegram commands.
        startCommands({
            db,
            telegram,
            chatId: config.telegramChatId,
            announcementTopicId: config.announcementTopicId,
            onXpReport,

            onApiUsageReport: (targetChatId) =>
                sendApiUsageReport({
                    db,
                    sunlog,
                    telegram,
                    chatId: targetChatId
                }),

            // On-demand daily and weekly XP reports.
            onQuickXpReport: (hours, reportType, targetChatId) => {
                const endTimestamp = Math.floor(Date.now() / 1000);

                return sendXpReport({
                    db,
                    telegram,
                    chatId: targetChatId,
                    startTimestamp: endTimestamp - (hours * 3600),
                    endTimestamp,
                    reportType
                });
            }
        }),

        // Automatic daily XP report.
        startDailyXpReport({
            db,
            telegram,
            chatId: config.telegramReportChatId,
            announcementTopicId: config.announcementTopicId
        }),

        // Automatic weekly XP report.
        startWeeklyXpReport({
            db,
            telegram,
            chatId: config.telegramReportChatId,
            announcementTopicId: config.announcementTopicId
        })

    ]);
}

main().catch(error => {
    console.error("[FATAL]", error);
    process.exit(1);
});