export async function getLatestLog(sunlog, channel) {
    const result = await sunlog.getLogs({
        channel,
        limit: 1,
        order: "desc"
    });

    return result.logs?.[0] ?? null;
}

export async function getNewLogs(sunlog, channel, lastTimestamp) {
    const logs = [];

    let page = await sunlog.getLogs({
        channel,
        order: "asc",
        from: lastTimestamp,
        limit: 500
    });

    logs.push(...(page.logs || []));

    while (page.next_cursor) {
        page = await sunlog.getLogs({
            cursor: page.next_cursor,
            limit: 500
        });

        logs.push(...(page.logs || []));
    }

    return logs;
}
