export async function getLatestLogs(sunlog, channel, count = 1) {
    const result = await sunlog.getLogs({
        channel,
        limit: count,
        order: "desc"
    });

    return result.logs ?? [];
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
