const tehranDateFormatter = new Intl.DateTimeFormat(
    "en-US-u-ca-persian-nu-latn",
    { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }
);
const tehranTimeFormatter = new Intl.DateTimeFormat(
    "en-GB",
    { timeZone: "Asia/Tehran", hour: "2-digit", minute: "2-digit",
      second: "2-digit", hourCycle: "h23" }
);

function tehranParts(timestamp) {
    const date = new Date(timestamp * 1000);
    const parts = Object.fromEntries(
        tehranDateFormatter.formatToParts(date).map(p => [p.type, p.value])
    );
    return {
        date: `${parts.year}/${parts.month}/${parts.day}`,
        time: tehranTimeFormatter.format(date)
    };
}

export function parseXpLog(log) {
    const content = String(log.content || "");
    const amountMatch = content.match(/Meghdar\s*:\s*([\d,]+)/i);
    const identityMatch = content.match(
        /steam\s*:\s*(\S+)\s+(.+?)\s+id\s*:\s*(\d+)/i
    );

    if (!amountMatch || !identityMatch) return null;

    const amount = Number(amountMatch[1].replaceAll(",", ""));
    if (!Number.isSafeInteger(amount) || amount < 0) return null;

    const header = content.split(/\r?\n/)[0]?.trim() || "Unknown";
    const gangMatch = header.match(/^(.+?)\s+Gang\b/i);
    const eventType = gangMatch
        ? gangMatch[1].trim().toUpperCase()
        : (/\bXP\b/i.test(header) ? "XP" : "OTHER");

    const reasonMatch = content.match(/Dalil\s*:\s*([^\r\n]+)/i);
    const parts = tehranParts(log.ts);

    return {
        playerName: identityMatch[2].trim(),
        steamId: identityMatch[1].trim(),
        characterId: identityMatch[3].trim(),
        amount,
        eventType,
        reason: reasonMatch?.[1]?.trim() || null,
        tehranDate: parts.date,
        tehranTime: parts.time,
        eventTs: Number(log.ts)
    };
}

export function recordXpLog(db, channel, log) {
    const parsed = parseXpLog(log);
    if (!parsed) return false;

    db.recordXpEntry({
        channel,
        logId: log.id,
        ...parsed
    });
    return true;
}
