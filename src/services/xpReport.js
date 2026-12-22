
const TEHRAN_OFFSET_MS = 3.5 * 60 * 60 * 1000;

const REPORT_HOUR = 4;
const REPORT_MINUTE = 17;
const REPORT_SECOND = 30;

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

function getTehranDateTime(timestamp) {
    const date = new Date(timestamp * 1000);

    const parts = Object.fromEntries(
        dateFormatter.formatToParts(date)
            .map(p => [p.type, p.value])
    );

    return {
        date: `${parts.year}/${parts.month}/${parts.day}`,
        time: timeFormatter.format(date)
    };
}

function getNextTehran() {
    const now = Date.now();

    const gregorianFormatter = new Intl.DateTimeFormat(
        "en-US",
        {
            timeZone: "Asia/Tehran",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }
    );

    const parts = Object.fromEntries(
        gregorianFormatter.formatToParts(new Date(now))
            .map(p => [p.type, p.value])
    );

    const target = Date.UTC(
        Number(parts.year),
        Number(parts.month) - 1,
        Number(parts.day),
        REPORT_HOUR,
        REPORT_MINUTE,
        REPORT_SECOND
    ) - TEHRAN_OFFSET_MS;

    return target > now
        ? target
        : target + 86400000;
}

export async function sendXpReport({
    db,
    telegram,
    chatId,
    announcementTopicId,
    startTimestamp,
    endTimestamp,
    startDate,
    startTime,
    endDate,
    endTime,
    reportType = "Daily"
}) {
    const manualRange = Boolean(
        startDate && startTime && endDate && endTime
    );

    const start = manualRange
        ? { date: startDate, time: startTime }
        : getTehranDateTime(startTimestamp);

    const end = manualRange
        ? { date: endDate, time: endTime }
        : getTehranDateTime(endTimestamp);

    const startValue = `${start.date} ${start.time}`;
    const endValue = `${end.date} ${end.time}`;

    if (
        !/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/.test(startValue) ||
        !/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/.test(endValue) ||
        endValue <= startValue
    ) {
        throw new Error("Invalid XP report date range.");
    }

    const rows = db.getXpReportRows(
        start.date,
        start.time,
        end.date,
        end.time
    );

    const durationHours = manualRange
        ? null
        : (endTimestamp - startTimestamp) / 3600;

    let message =
        `📝 ${reportType} XP Report\n\n` +
        `📆 Start: ${start.date} ${start.time}\n` +
        `📆 End: ${end.date} ${end.time}\n` +
        `⏰ Duration: ${durationHours === null ? "Custom range" : durationHours + " hours"}\n`;

    if (!rows.length) {
        message +=
            "\nNo XP entries recorded during this period.";
    } else {
        const total = rows.reduce(
            (sum, player) =>
                sum + Number(player.total_amount),
            0
        );

        const totalEntries = rows.reduce(
            (sum, player) =>
                sum + Number(player.entries),
            0
        );

        message +=
            `\n🍀 Total XP = ${total.toLocaleString("en-US")}` +
            `\n🙆‍♂️ Players = ${rows.length}`+
            `\n`;

        for (const player of rows) {
            message +=
                `\n• ${player.player_name} = ` +
                `${Number(player.total_amount).toLocaleString("en-US")} XP `;
        }
    }

    await telegram.sendMessage(
        chatId,
        message,
        announcementTopicId
    );

    db.addActivity(
        "xp_report_sent",
        `${start.date} ${start.time} to ${end.date} ${end.time}; ${rows.length} players`
    );

    console.log(
        `[XP REPORT] Sent report: ${start.date} ${start.time} - ${end.date} ${end.time}`
    );
}

// Daily report scheduler.

export async function startDailyXpReport({
    db,
    telegram,
    chatId,
    announcementTopicId
}) {
    console.log(
        "[XP REPORT] Daily scheduler started."
    );

    while (true) {
        const nextRun = getNextTehran();
        const delay = Math.max(0, nextRun - Date.now());

        console.log(
            `[XP REPORT] Next daily report: ${new Date(nextRun).toISOString()}`
        );

        await new Promise(resolve => setTimeout(resolve, delay));

        const endTimestamp = Math.floor(nextRun / 1000);
        const startTimestamp = endTimestamp - 86400;

        try {
            await sendXpReport({
                db,
                telegram,
                chatId,
                announcementTopicId,
                startTimestamp,
                endTimestamp
            });

            db.setSetting(
                "xp_last_daily_report_at",
                endTimestamp
            );

        } catch (error) {
            console.error(
                "[XP REPORT] Daily report failed:",
                error.message
            );

            db.addActivity(
                "xp_report_error",
                error.message
            );
        }
    }
}

function getNextTuesdayTehran() {
    const now = Date.now();

    const formatter = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Tehran",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    });

    const parts = Object.fromEntries(
        formatter.formatToParts(new Date(now))
            .map(p => [p.type, p.value])
    );

    const year = Number(parts.year);
    const month = Number(parts.month);
    const day = Number(parts.day);

    // Calculate today's weekday using the Tehran calendar date.
    const weekday = new Date(
        Date.UTC(year, month - 1, day)
    ).getUTCDay();

    // Tuesday = 2.
    let daysUntilTuesday = (2 - weekday + 7) % 7;

    let target = Date.UTC(
        year,
        month - 1,
        day + daysUntilTuesday,
        REPORT_HOUR,
        REPORT_MINUTE,
        REPORT_SECOND
    ) - TEHRAN_OFFSET_MS;

    // If Tuesday's report time has already passed,
    // schedule for next Tuesday.
    if (target <= now) {
        target += 7 * 86400000;
    }

    return target;
}

export async function startWeeklyXpReport({
    db,
    telegram,
    chatId,
    announcementTopicId
}) {
    console.log("[XP REPORT] Weekly scheduler started.");

    while (true) {
        const nextRun = getNextTuesdayTehran();
        const delay = Math.max(0, nextRun - Date.now());

        console.log(
            `[XP REPORT] Next weekly report: ${new Date(nextRun).toISOString()}`
        );

        await new Promise(resolve => setTimeout(resolve, delay));

        const endTimestamp = Math.floor(nextRun / 1000);
        const startTimestamp = endTimestamp - 7 * 86400;

        try {
            await sendXpReport({
                db,
                telegram,
                chatId,
                announcementTopicId,
                startTimestamp,
                endTimestamp,
                reportType: "Weekly"
            });

            db.setSetting(
                "xp_last_weekly_report_at",
                endTimestamp
            );

        } catch (error) {
            console.error(
                "[XP REPORT] Weekly report failed:",
                error.message
            );

            db.addActivity(
                "xp_report_error",
                error.message
            );
        }
    }
}