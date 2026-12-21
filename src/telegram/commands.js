
import { setTimeout as sleep } from "node:timers/promises";

export async function startCommands({
    db, telegram, chatId: configuredChatId, announcementTopicId, onXpReport
}) {
    let offset = 0;

    console.log("[COMMANDS] Listener started.");

    while (true) {
        try {
            const updates = await telegram.getUpdates(offset);

            for (const update of updates) {
                const message = update.message;

                if (message?.text) {
                    const command = message.text
                        .trim()
                        .split(/\s+/)[0]
                        .split("@")[0]
                        .toLowerCase();

                    const chatId = message.chat.id;
                    const threadId = message.message_thread_id ?? null;

                    if (command === "/start" || command === "/help") {
                        await telegram.sendMessage(
                            chatId,
                            [
                                "Sunlog Monitor Bot",
                                "",
                                "/start - Start the bot",
                                "/help - Show commands",
                                "/id - Show this chat ID",
                                "/status - Show monitoring status",
                                "/xpreport - Send the last-hour XP/items report to Announcements"
                            ].join("\n"),
                            threadId
                        );

                    } else if (command === "/id") {
                        await telegram.sendMessage(
                            chatId,
                            [
                                `Chat ID: ${chatId}`,
                                `Topic ID: ${threadId ?? "General topic / no topic ID"}`
                            ].join("\n"),
                            threadId
                        );

                    } else if (command === "/xpreport" || command === "/xp") {
                        if (typeof onXpReport === "function") {
                            await onXpReport();
                            await telegram.sendMessage(
                                chatId,
                                "✅ XP report sent to the Announcements topic.",
                                threadId
                            );
                        }

                    } else if (command === "/status") {
                        const stats = db.getStats();

                        await telegram.sendMessage(
                            chatId,
                            [
                                "📊 SUNLOG BOT STATUS",
                                "",
                                `Channels: ${stats.channels}`,
                                `Initialized: ${stats.initialized}`,
                                `Delivered logs: ${stats.sent_logs}`,
                                `Pending logs: ${stats.pending_logs}`,
                                `Tracked players: ${db.getXpPlayerCount()}`
                            ].join("\n"),
                            threadId
                        );
                    }
                }

                // Advance only after this update has been handled.
                offset = update.update_id + 1;
            }

        } catch (error) {
            console.error("[COMMANDS] Error:", error.message);
            await sleep(3000);
        }
    }
}
