export async function ensureTopic({ db, telegram, chatId, channel }) {
    const existing = db.getChannel(channel.channel);

    if (existing?.topic_id) {
        return existing.topic_id;
    }

    const title = `${channel.label} · ${channel.channel}`.slice(0, 128);

    console.log(`[TOPIC] Creating topic for ${channel.channel}...`);

    const topic = await telegram.createForumTopic(chatId, title);

    db.setTopicId(channel.channel, topic.message_thread_id);

    console.log(
        `[TOPIC] Created ${channel.channel}: ${topic.message_thread_id}`
    );

    return topic.message_thread_id;
}
