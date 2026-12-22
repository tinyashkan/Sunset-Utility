
import { setTimeout as sleep } from "node:timers/promises";

const pendingXpRanges = new Map();

function normalizeDigits(value) {
    return String(value)
        .replace(/[۰-۹]/g, digit =>
            String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))
        )
        .replace(/[٠-٩]/g, digit =>
            String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))
        );
}

function parseDateTime(value) {
    const normalized = normalizeDigits(value.trim());

    const match = normalized.match(
        /^(\d{4}\/\d{2}\/\d{2})\s+(\d{2}:\d{2}:\d{2})$/
    );

    if (!match) return null;

    const [, date, time] = match;

    const [year, month, day] = date.split("/").map(Number);
    const [hour, minute, second] = time.split(":").map(Number);

    if (
        year < 1 ||
        month < 1 || month > 12 ||
        day < 1 || day > 31 ||
        hour > 23 ||
        minute > 59 ||
        second > 59
    ) {
        return null;
    }

    return { date, time };
}

export async function startCommands({
    db,
    telegram,
    chatId: configuredChatId,
    announcementTopicId,
    onXpReport
}) {
    let offset = 0;

    console.log("[COMMANDS] Listener started.");

    while (true) {
        try {
            const updates = await telegram.getUpdates(offset);

            for (const update of updates) {
                const message = update.message;

                if (!message?.text) {
                    offset = update.update_id + 1;
                    continue;
                }

                const text = message.text.trim();

                const command = text
                    .split(/\s+/)[0]
                    .split("@")[0]
                    .toLowerCase();

                const currentChatId = message.chat.id;
                const threadId =
                    message.message_thread_id ?? null;

                // Cancel an ongoing report conversation.
                if (command === "/cancel") {
                    pendingXpRanges.delete(currentChatId);

                    await telegram.sendMessage(
                        currentChatId,
                        "❌ XP report cancelled.",
                        threadId
                    );

                } else if (pendingXpRanges.has(currentChatId)) {

                    const state = pendingXpRanges.get(currentChatId);
                    const parsed = parseDateTime(text);

                    if (!parsed) {
                        await telegram.sendMessage(
                            currentChatId,
                            "❌ Invalid date or time format.\n\n" +
                            "Please use:\n" +
                            "1405/10/01 14:30:00\n\n" +
                            "Example: 1405/10/01 14:30:00",
                            threadId
                        );

                        offset = update.update_id + 1;
                        continue;
                    }

                    if (state.step === "start") {
                        state.startDate = parsed.date;
                        state.startTime = parsed.time;
                        state.step = "end";

                        await telegram.sendMessage(
                            currentChatId,
                            "✅ Start date saved.\n\n" +
                            "Now send the END date and time.\n\n" +
                            "Format: 1405/10/02 14:30:00",
                            threadId
                        );

                    } else if (state.step === "end") {

                        const startValue =
                            `${state.startDate} ${state.startTime}`;

                        const endValue =
                            `${parsed.date} ${parsed.time}`;

                        if (endValue <= startValue) {
                            await telegram.sendMessage(
                                currentChatId,
                                "❌ End date/time must be later than start date/time.\n\n" +
                                "Please enter the END date and time again.",
                                threadId
                            );

                            offset = update.update_id + 1;
                            continue;
                        }

                        pendingXpRanges.delete(currentChatId);

                        try {
                            await onXpReport({
                                startDate: state.startDate,
                                startTime: state.startTime,
                                endDate: parsed.date,
                                endTime: parsed.time,
                                reportTitle: "CUSTOM XP REPORT"
                            });

                            await telegram.sendMessage(
                                currentChatId,
                                "✅ Your XP report was successfully sent to Announcements.",
                                threadId
                            );

                        } catch (error) {
                            console.error(
                                "[COMMANDS] XP report failed:",
                                error.message
                            );

                            await telegram.sendMessage(
                                currentChatId,
                                "❌ Failed to generate XP report: " +
                                error.message,
                                threadId
                            );
                        }
                    }

                } else if (
                    command === "/start" ||
                    command === "/help"
                ) {
                    await telegram.sendMessage(
                        currentChatId,
                        [
                            "Sunlog Monitor Bot",
                            "",
                            "/start - Start the bot",
                            "/help - Show commands",
                            "/id - Show this chat ID",
                            "/status - Show monitoring status",
                            "/xpreport - Generate a custom XP report",
                            "/cancel - Cancel current report"
                        ].join("\n"),
                        threadId
                    );

                } else if (command === "/id") {
                    await telegram.sendMessage(
                        currentChatId,
                        [
                            `Chat ID: ${currentChatId}`,
                            `Topic ID: ${threadId ?? "General topic / no topic ID"}`
                        ].join("\n"),
                        threadId
                    );

                } else if (
                    command === "/xpreport" ||
                    command === "/xp"
                ) {
                    if (typeof onXpReport !== "function") {
                        await telegram.sendMessage(
                            currentChatId,
                            "❌ XP report service is unavailable.",
                            threadId
                        );
                    } else {
                        pendingXpRanges.set(currentChatId, {
                            step: "start"
                        });

                        await telegram.sendMessage(
                            currentChatId,
                            "📊 CUSTOM XP REPORT\n\n" +
                            "Send the START date and time.\n\n" +
                            "Use Iranian (Jalali) date format:\n\n" +
                            "1405/10/01 14:30:00\n\n" +
                            "Format: YYYY/MM/DD HH:mm:ss\n" +
                            "Timezone: Tehran\n\n" +
                            "Use /cancel to stop.",
                            threadId
                        );
                    }

                } else if (command === "/status") {
                    const stats = db.getStats();

                    await telegram.sendMessage(
                        currentChatId,
                        [
                            "📊 SUNLOG BOT STATUS",
                            "",
                            `Channels: ${stats.channels}`,
                            `Initialized: ${stats.initialized}`,
                            `Delivered logs: ${stats.sent_logs}`,
                            `Pending logs: ${stats.pending_logs}`
                        ].join("\n"),
                        threadId
                    );
                }

                offset = update.update_id + 1;
            }

        } catch (error) {
            console.error(
                "[COMMANDS] Error:",
                error.message
            );

            await sleep(3000);
        }
    }
}
