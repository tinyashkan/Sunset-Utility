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

export function formatLog(channel, log) {
    const date = new Date(log.ts * 1000);

    const parts = Object.fromEntries(
        dateFormatter.formatToParts(date)
            .map(part => [part.type, part.value])
    );

    const dateText = `${parts.year}/${parts.month}/${parts.day}`;
    const timeText = timeFormatter.format(date);

    return [
        `📡 Channel: ${channel.label}`,
        `🕒 Time: ${dateText} ${timeText} (Tehran)`,
        `🆔 Log ID: ${log.id}`,
        "",
        log.content || "(Empty log)"
    ].join("\n");
}
