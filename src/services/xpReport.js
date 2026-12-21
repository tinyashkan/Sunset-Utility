export async function sendXpReport({ db, telegram, chatId, announcementTopicId }) {
    const now = Math.floor(Date.now() / 1000);
    const since = now - 60 * 60;
    const rows = db.getXpReportRows(since);

    const dateTime = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Tehran",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit",
        hourCycle: "h23"
    }).format(new Date(now * 1000));

    let message = `📈 Token XP / Items Report\n⏰ Last 60 minutes\n🕒 ${dateTime}\n`;

    if (!rows.length) {
        message += "\nNo XP or item entries recorded during this period.";
    } else {
        const grouped = new Map();
        for (const row of rows) {
            if (!grouped.has(row.event_type)) grouped.set(row.event_type, []);
            grouped.get(row.event_type).push(row);
        }

        for (const [type, players] of grouped) {
            const total = players.reduce((sum, p) => sum + Number(p.total_amount), 0);
            message += `\n\n${type} — Total: ${total.toLocaleString("en-US")}`;
            for (const player of players) {
                message += `\n• ${player.player_name}: ${Number(player.total_amount).toLocaleString("en-US")} (${player.entries} entries)`;
            }
        }
        message += `\n\nTotal entries: ${rows.reduce((n, r) => n + Number(r.entries), 0)}`;
    }

    await telegram.sendMessage(chatId, message, announcementTopicId);
    db.addActivity("xp_report_sent", `Report for last 60 minutes; ${rows.length} player/type rows`);
}
