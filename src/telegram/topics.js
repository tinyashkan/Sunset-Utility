import {
    existsSync,
    readFileSync,
    writeFileSync,
    renameSync
} from "node:fs";

import { config } from "../config.js";

const registryPath = "./data/topic-registry.json";

function readRegistry() {
    if (!existsSync(registryPath)) return {};

    try {
        return JSON.parse(readFileSync(registryPath, "utf8"));
    } catch (error) {
        throw new Error(
            `Cannot read topic registry: ${error.message}`
        );
    }
}

function writeRegistry(registry) {
    const tempPath = `${registryPath}.tmp`;

    writeFileSync(
        tempPath,
        JSON.stringify(registry, null, 2)
    );

    renameSync(tempPath, registryPath);
}

export function getPersistentChannelState(channel) {
    return readRegistry()[channel] || {};
}

export function savePersistentChannelState(channel, updates) {
    const registry = readRegistry();

    registry[channel] = {
        ...(registry[channel] || {}),
        ...updates
    };

    writeRegistry(registry);
}

function formatTopicName(label) {
    return label
        .replace(/\s*-\s*Outcasts/gi, "")
        .replace(/\s*\.\s*gang_outcasts_.*/i, "")
        .trim();
}

export async function ensureTopic({
    db,
    telegram,
    chatId,
    channel
}) {
    const existing = db.getChannel(channel.channel);

    // First check the database.
    if (existing?.topic_id) {
        savePersistentChannelState(channel.channel, {
            topic_id: existing.topic_id
        });

        return existing.topic_id;
    }

    // Then check the persistent registry.
    const persistent = getPersistentChannelState(channel.channel);

    if (persistent.topic_id) {
        console.log(
            `[TOPIC] Reusing saved topic for ${channel.channel}: ${persistent.topic_id}`
        );

        db.setTopicId(channel.channel, persistent.topic_id);

        return persistent.topic_id;
    }

    // Only create a topic if we have never saved its ID.
    const topicName = formatTopicName(channel.label).slice(0, 128);

    console.log(`[TOPIC] Creating new topic: ${topicName}`);

    const topic = await telegram.createForumTopic(
        chatId,
        topicName
    );

    const topicId = topic.message_thread_id;

    db.setTopicId(channel.channel, topicId);

    savePersistentChannelState(channel.channel, {
        topic_id: topicId
    });

    console.log(
        `[TOPIC] Created ${channel.channel}: ${topicId}`
    );

    return topicId;
}
