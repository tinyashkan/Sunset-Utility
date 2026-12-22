
const dateFormatter = new Intl.DateTimeFormat(
    "en-US-u-ca-persian-nu-latn",
    {
        timeZone: "Asia/Tehran",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }
);

const timeFormatter = new Intl.DateTimeFormat(
    "en-GB",
    {
        timeZone: "Asia/Tehran",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23"
    }
);

function getTehranDateTime() {
    const now = new Date();

    const parts = Object.fromEntries(
        dateFormatter.formatToParts(now)
            .map(part => [part.type, part.value])
    );

    return `${parts.year}/${parts.month}/${parts.day} ${timeFormatter.format(now)}`;
}

export async function sendApiUsageReport({
    db,
    sunlog,
    telegram,
    chatId
}) {
    const account = await sunlog.getMe();

    const used = Number(account.usage?.today ?? 0);
    const dailyLimit = account.limits?.per_day;

    const remaining = dailyLimit == null
        ? "Unlimited"
        : Math.max(0, Number(dailyLimit) - used)
            .toLocaleString("en-US");

    const report =
        `📊 Sunlog API Daily Usage Report:\n\n` +
        `🔹 Requests used today = ${used.toLocaleString("en-US")}\n` +
        `🔹 Requests remaining = ${remaining}\n\n` +
        `⏰ Time: ${getTehranDateTime()}`;

    // Send directly to the chat that requested the report.
    await telegram.sendCommandMessage(chatId, report);

    db.addActivity(
        "api_usage_report_sent",
        `Manual report sent to chat ${chatId}`
    );
}
