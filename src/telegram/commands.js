
import { setTimeout as sleep } from "node:timers/promises";

const pendingXpRanges = new Map();

function runInBackground(task, label) {
    Promise.resolve()
        .then(task)
        .catch(error => {
            console.error(`[COMMANDS] ${label}:`, error.message);
        });
}

const MAIN_MENU_KEYBOARD = {
    keyboard: [
        [
            { text: "📊 Usage" },
            { text: "📈 Stats" }
        ],
        [
            { text: "📅 Daily XP" },
            { text: "📆 Weekly XP" }
        ],
        [
            { text: "📝 XP Report" }
        ]
    ],
    resize_keyboard: true,
    is_persistent: true,
    input_field_placeholder: "Choose an action..."
};

const buttonCommands = {
    "📊 Usage": "/usage",
    "📈 Stats": "/status",
    "📅 Daily XP": "/dailyxp",
    "📆 Weekly XP": "/weeklyxp",
    "📝 XP Report": "/xpreport"
};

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
    reportTopicId,
    onXpReport,
    onApiUsageReport,
    onQuickXpReport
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

                const command = buttonCommands[text] || text.split(/\s+/)[0].split("@")[0].toLowerCase();

                const currentChatId = message.chat.id;
                const threadId =
                    message.message_thread_id ?? null;

                if (pendingXpRanges.has(currentChatId)) {

                    const state = pendingXpRanges.get(currentChatId);
                    const parsed = parseDateTime(text);

                    if (!parsed) {
                        pendingXpRanges.delete(currentChatId);

                        await telegram.sendCommandMessage(
                            currentChatId,
                            "❌ Custom XP report cancelled.\n\n",
                            threadId
                        );

                        offset = update.update_id + 1;
                        continue;
                    }

                    if (state.step === "start") {
                        state.startDate = parsed.date;
                        state.startTime = parsed.time;
                        state.step = "end";

                        await telegram.sendCommandMessage(
                            currentChatId,
                            "📊 Custom XP Report\n\n" +
                            "✅ Start date saved.\n\n" +
                            "Send the End Date & Time.\n\n" +
                            "Example: 1405/12/12 12:00:00\n\n",
                            threadId
                        );

                    } else if (state.step === "end") {

                        const startValue =
                            `${state.startDate} ${state.startTime}`;

                        const endValue =
                            `${parsed.date} ${parsed.time}`;

                        if (endValue <= startValue) {
                            pendingXpRanges.delete(currentChatId);

                            await telegram.sendCommandMessage(
                                currentChatId,
                                "❌ Custom XP report cancelled.\n\n" +
                                "The end date must be later than the start date.",
                                threadId
                            );

                            offset = update.update_id + 1;
                            continue;
                        }

                        pendingXpRanges.delete(currentChatId);

                        runInBackground(async () => {
                            try {
                                await onXpReport({
                                    startDate: state.startDate,
                                    startTime: state.startTime,
                                    endDate: parsed.date,
                                    endTime: parsed.time,
                                    reportType: "Custom"
                                }, currentChatId);

                            } catch (error) {
                                console.error(
                                    "[COMMANDS] XP report failed:",
                                    error.message
                                );

                                await telegram.sendCommandMessage(
                                    currentChatId,
                                    "❌ Failed to generate XP report: " +
                                    error.message,
                                    threadId
                                );
                            }
                        }, "Custom XP report failed");
                    }

                } else if (
                    command === "/start" ||
                    command === "/help"
                ) {
                    await telegram.sendCommandMessage(
                        currentChatId,
                        [
                            "🌅 Sunset Utility Bot",
                            "",
                            "Welcome! Choose a action using the menu!",
                            "",
                            "📊 Usage = Daily Request Usage",
                            "📈 Stats = Bot Initialization statistics",
                            "📅 Daily XP — Last 24 hours",
                            "📆 Weekly XP — Last 7 days",
                            "📋 XP Report = Custom Date XP Report",
                        ].join("\n"),
                        threadId,
                        MAIN_MENU_KEYBOARD
                    );

                } 
                else if (command === "/xpreport" || command === "/xp") {
                    if (typeof onXpReport !== "function") {
                        await telegram.sendCommandMessage(
                            currentChatId,
                            "❌ XP report service is unavailable.",
                            threadId
                        );
                    } 
                    else {
                        pendingXpRanges.set(currentChatId, {
                            step: "start"
                        });

                        await telegram.sendCommandMessage(
                            currentChatId,
                            "📊 Custom XP Report\n\n" +
                            "Send the START Date & Time.\n\n" +
                            "Example: 1405/12/12 12:00:00\n\n",
                            threadId
                        );
                    }
                }
                else if (command === "/usage" || command === "/apiusage") {
                    if (typeof onApiUsageReport !== "function") {
                        await telegram.sendCommandMessage(
                            currentChatId,
                            "❌ API usage report service is unavailable.",
                            threadId
                        );
                    }
                    else {
                        runInBackground(async () => {
                            try {
                                await onApiUsageReport(currentChatId);
                            } catch (error) {
                                console.error(
                                    "[COMMANDS] API usage report failed:",
                                    error.message
                                );

                                await telegram.sendCommandMessage(
                                    currentChatId,
                                    "❌ Failed to generate API usage report: " +
                                    error.message,
                                    threadId
                                );
                            }
                        }, "API usage report failed");
                    }
                }
                else if (command === "/status") {
                    const stats = db.getStats();

                    await telegram.sendCommandMessage(
                        currentChatId,
                        [
                            "📊 Sunlog Bot Stats",
                            "",
                            `Channels = ${stats.channels}`,
                            `Logs Sent = ${stats.sent_logs}`,
                            `Logs pending = ${stats.pending_logs}`
                        ].join("\n"),
                        threadId
                    );
                    
                }
                else if (command === "/dailyxp" || command === "/weeklyxp") {
                    if (typeof onQuickXpReport !== "function") {
                        await telegram.sendCommandMessage(
                            currentChatId,
                            "❌ XP report service is unavailable.",
                            threadId
                        );
                    } else {
                        const isDaily = command === "/dailyxp";

                        const hours = isDaily ? 24 : 168;
                        const reportType = isDaily ? "Daily" : "Weekly";

                        runInBackground(async () => {
                            try {
                                await onQuickXpReport(
                                    hours,
                                    reportType,
                                    currentChatId
                                );
                            } catch (error) {
                                console.error(
                                    "[COMMANDS] Quick XP report failed:",
                                    error.message
                                );

                                await telegram.sendCommandMessage(
                                    currentChatId,
                                    `❌ Failed to generate ${reportType.toLowerCase()} XP report: ` +
                                    error.message,
                                    threadId
                                );
                            }
                        }, "Quick XP report failed");
                    }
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
