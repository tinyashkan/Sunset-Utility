
const API_BASE = "https://api.telegram.org/bot";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export class TelegramClient {
    constructor(token) {
        this.baseUrl = `${API_BASE}${token}`;

        this.highPriorityQueue = [];
        this.normalQueue = [];

        this.processingQueue = false;
        this.lastRequestAt = 0;

        // Keep existing Telegram rate protection.
        this.minIntervalMs = 3200;
    }

    validateForumTopic(chatId, threadId) {
        if (Number(threadId) === 1) {
            return Promise.resolve(true);
        }

        return this.queuedRequest("sendChatAction", {
            chat_id: chatId,
            message_thread_id: Number(threadId),
            action: "typing"
        });
    }

    queuedRequest(method, params = {}, priority = false) {
        return new Promise((resolve, reject) => {
            const task = { method, params, resolve, reject };

            if (priority) {
                this.highPriorityQueue.push(task);
            } else {
                this.normalQueue.push(task);
            }

            this.processQueue();
        });
    }

    async processQueue() {
        if (this.processingQueue) return;

        this.processingQueue = true;

        try {
            while (
                this.highPriorityQueue.length ||
                this.normalQueue.length
            ) {
                const task = this.highPriorityQueue.length
                    ? this.highPriorityQueue.shift()
                    : this.normalQueue.shift();

                const wait = this.minIntervalMs -
                    (Date.now() - this.lastRequestAt);

                if (wait > 0) {
                    await sleep(wait);
                }

                this.lastRequestAt = Date.now();

                try {
                    const result = await this.request(
                        task.method,
                        task.params
                    );

                    task.resolve(result);

                } catch (error) {
                    task.reject(error);
                }
            }

        } finally {
            this.processingQueue = false;

            if (
                this.highPriorityQueue.length ||
                this.normalQueue.length
            ) {
                this.processQueue();
            }
        }
    }

    async request(method, params = {}) {
        for (let attempt = 1; attempt <= 5; attempt++) {
            let response;

            try {
                response = await fetch(`${this.baseUrl}/${method}`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(params),
                    signal: AbortSignal.timeout(40000)
                });
            } catch (error) {
                if (attempt === 5) throw error;

                await sleep(1500 * attempt);
                continue;
            }

            let result;

            try {
                result = await response.json();
            } catch {
                if (attempt === 5) {
                    throw new Error(
                        `Telegram ${method}: invalid JSON response`
                    );
                }

                await sleep(1500 * attempt);
                continue;
            }

            if (response.ok && result.ok) {
                return result.result;
            }

            if (response.status === 429) {
                const retryAfter = Number(
                    result.parameters?.retry_after || 5
                );

                console.warn(
                    `[TELEGRAM] Rate limited; waiting ${retryAfter + 1}s.`
                );

                await sleep((retryAfter + 1) * 1000);
                continue;
            }

            if (response.status >= 500 && attempt < 5) {
                await sleep(1500 * attempt);
                continue;
            }

            throw new Error(
                `Telegram ${method} failed (${response.status}): ` +
                `${result.description || "Unknown error"}`
            );
        }

        throw new Error(
            `Telegram ${method}: retry limit reached`
        );
    }

    getMe() {
        return this.queuedRequest("getMe");
    }

    deleteWebhook() {
        return this.queuedRequest("deleteWebhook", {
            drop_pending_updates: false
        });
    }

    createForumTopic(chatId, name) {
        return this.queuedRequest("createForumTopic", {
            chat_id: chatId,
            name: name.slice(0, 128)
        });
    }

    deleteMessage(chatId, messageId) {
        return this.queuedRequest("deleteMessage", {
            chat_id: chatId,
            message_id: messageId
        });
    }

    sendMessage(chatId, text, threadId = null, replyMarkup = null, priority = false) {
        const params = { chat_id: chatId, text };

        if (
            threadId !== null &&
            String(threadId) !== "1"
        ) {
            params.message_thread_id = Number(threadId);
        }

        if (replyMarkup) {
            params.reply_markup = replyMarkup;
        }

        return this.queuedRequest("sendMessage", params, priority);
    }

    sendCommandMessage(chatId, text, threadId = null, replyMarkup = null) {
        return this.sendMessage(
            chatId,
            text,
            threadId,
            replyMarkup,
            true
        );
    }

    getUpdates(offset = 0) {
        // Long polling must NOT occupy the outgoing queue.
        return this.request("getUpdates", {
            offset,
            timeout: 25,
            allowed_updates: ["message"]
        });
    }

    async sendLog(chatId, threadId, text) {
        const characters = Array.from(text);
        const chunks = [];

        for (let i = 0; i < characters.length; i += 3500) {
            chunks.push(
                characters.slice(i, i + 3500).join("")
            );
        }

        for (let i = 0; i < chunks.length; i++) {
            const prefix = chunks.length > 1
                ? `[Part ${i + 1}/${chunks.length}]\n`
                : "";

            await this.sendMessage(
                chatId,
                prefix + chunks[i],
                threadId
            );
        }
    }
}
