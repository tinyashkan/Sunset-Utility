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

    const persistent = getPersistentChannelState(
        channel.channel
    );

    const savedTopicId =
        existing?.topic_id || persistent.topic_id;

    const isXpChannel = /token\s*xp|\bxp\b/i.test(
        channel.channel + " " + channel.label
    );

    // 1. Validate the existing Telegram topic.
    if (savedTopicId) {
        try {
            await telegram.validateForumTopic(
                chatId,
                savedTopicId
            );

            console.log(
                `[TOPIC] Verified ${channel.channel}: ${savedTopicId}`
            );

            // Keep SQLite and JSON synchronized.
            db.setTopicId(
                channel.channel,
                savedTopicId
            );

            savePersistentChannelState(
                channel.channel,
                { topic_id: savedTopicId }
            );

            return savedTopicId;

        } catch (error) {

            // Only recover if Telegram confirms
            // that the topic no longer exists.
            if (
                !/message thread not found/i.test(
                    error.message
                )
            ) {
                throw error;
            }

            console.warn(
                `[TOPIC] Deleted topic detected: ${channel.channel}`
            );

            console.warn(
                `[TOPIC] Cleaning channel data: ${channel.channel}`
            );

            // 2. Reset this channel's database records.
            db.resetChannelForTopicRecovery(
                channel.channel,
                isXpChannel
            );

            // 3. Reset its persistent initialization state.
            savePersistentChannelState(
                channel.channel,
                {
                    topic_id: null,
                    initialized: false
                }
            );

            console.log(
                `[TOPIC] Channel data successfully reset: ${channel.channel}`
            );
        }
    }

    // 4. Create a replacement Telegram topic.
    const topicName = formatTopicName(
        channel.label
    ).slice(0, 128);

    console.log(
        `[TOPIC] Creating replacement topic: ${topicName}`
    );

    const topic = await telegram.createForumTopic(
        chatId,
        topicName
    );

    const newTopicId = topic.message_thread_id;

    if (
        !Number.isSafeInteger(newTopicId) ||
        newTopicId <= 0
    ) {
        throw new Error(
            `Invalid topic ID returned for ${channel.channel}`
        );
    }

    // 5. Save the new ID.
    db.setTopicId(
        channel.channel,
        newTopicId
    );

    savePersistentChannelState(
        channel.channel,
        {
            topic_id: newTopicId,
            initialized: false
        }
    );

    console.log(
        `[TOPIC] Replacement created for ${channel.channel}: ${newTopicId}`
    );

    return newTopicId;
}