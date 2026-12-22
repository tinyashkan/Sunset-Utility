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

const announcementTopicId = Number(required("ANNOUNCEMENT_TOPIC_ID"));

if (!Number.isSafeInteger(announcementTopicId) || announcementTopicId <= 0) {
    throw new Error("ANNOUNCEMENT_TOPIC_ID must be a positive Telegram forum topic message_thread_id.");
}

const pollInterval = Number(process.env.POLL_INTERVAL_MS || 180000);

if (!Number.isFinite(pollInterval) || pollInterval < 60000) {
    throw new Error("POLL_INTERVAL_MS must be at least 60000.");
}

export const config = {
    telegramToken: required("TELEGRAM_BOT_TOKEN"),
    telegramChatId,
    telegramReportChatId,
    announcementTopicId,
    sunlogKey: required("SUNLOG_KEY"),
    pollInterval,
    databasePath: process.env.DATABASE_PATH || "./data/bot.sqlite"
};
