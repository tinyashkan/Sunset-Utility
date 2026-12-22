import 'dotenv/config';

function required(name) {
    const value = process.env[name];

    if (!value || !value.trim()) {
        throw new Error(`Missing environment variable: ${name}`);
    }

    return value.trim();
}

const telegramChatId = Number(required("TELEGRAM_CHAT_ID"));

if (!Number.isSafeInteger(telegramChatId)) {
    throw new Error("TELEGRAM_CHAT_ID must be a valid integer.");
}

const telegramReportChatId = Number(
    required("TELEGRAM_REPORT_CHAT_ID")
);

if (!Number.isSafeInteger(telegramReportChatId)) {
    throw new Error(
        "TELEGRAM_REPORT_CHAT_ID must be a valid integer."
    );
}

const reportTopicId = Number(required("REPORT_TOPIC_ID"));

if (!Number.isSafeInteger(reportTopicId) || reportTopicId <= 0) {
    throw new Error("REPORT_TOPIC_ID must be a positive Telegram forum topic message_thread_id.");
}

const pollInterval = Number(process.env.POLL_INTERVAL_MS || 180000);

if (!Number.isFinite(pollInterval) || pollInterval < 60000) {
    throw new Error("POLL_INTERVAL_MS must be at least 60000.");
}

export const config = {
    telegramToken: required("TELEGRAM_BOT_TOKEN"),
    telegramChatId,
    telegramReportChatId,
    reportTopicId,
    sunlogKey: required("SUNLOG_KEY"),
    pollInterval,
    testingMode: process.env.TESTING_MODE === "true",
    databasePath: process.env.DATABASE_PATH || "./data/bot.sqlite"
};
