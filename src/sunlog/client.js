const API_BASE = "https://log-api.vmp.ir";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export class SunlogClient {
    constructor(key) {
        this.key = key;
    }

    async request(path, params = {}) {
        const url = new URL(path, API_BASE);

        for (const [key, value] of Object.entries(params)) {
            if (value !== undefined && value !== null) {
                url.searchParams.set(key, String(value));
            }
        }

        for (let attempt = 1; attempt <= 5; attempt++) {
            let response;

            try {
                response = await fetch(url, {
                    headers: {
                        Authorization: `Bearer ${this.key}`
                    },
                    signal: AbortSignal.timeout(30000)
                });
            } catch (error) {
                if (attempt === 5) throw error;
                await sleep(1500 * attempt);
                continue;
            }

            let body;

            try {
                body = await response.json();
            } catch {
                if (attempt === 5) {
                    throw new Error("Sunlog returned an invalid JSON response.");
                }
                await sleep(1500 * attempt);
                continue;
            }

            if (response.ok) {
                return body;
            }

            if (response.status === 429 && body.error === "rate_limited") {
                const seconds = Number(
                    response.headers.get("Retry-After") || 5
                );

                console.warn(`[SUNLOG] Rate limited; waiting ${seconds}s.`);
                await sleep(seconds * 1000 + 500);
                continue;
            }

            // Do not repeatedly retry a daily-limit error.
            if (response.status === 429 && body.error === "daily_limit") {
                throw new Error(`SUNLOG_DAILY_LIMIT: ${body.message}`);
            }

            if (response.status >= 500 && attempt < 5) {
                await sleep(1500 * attempt);
                continue;
            }

            throw new Error(
                `Sunlog ${response.status} ${body.error || "error"}: ` +
                `${body.message || "Request failed"}`
            );
        }

        throw new Error("Sunlog request retry limit reached.");
    }

    getMe() {
        return this.request("/v1/me");
    }

    getChannels() {
        return this.request("/v1/channels");
    }

    getLogs(params = {}) {
        return this.request("/v1/logs", params);
    }
}
