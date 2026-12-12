import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_GOTO_TIMEOUT_MS, DEFAULT_GOTO_WAIT_UNTIL, DEFAULT_RETRY_MAX_ATTEMPTS, loadConfig, toProxyUrl } from "./config.js";

describe("loadConfig", () => {
    it("環境変数が無ければプロキシ無し・証明書検証あり・goto は既定値", () => {
        assert.deepEqual(loadConfig({}), {
            proxy: undefined,
            ignoreHTTPSErrors: false,
            goto: { waitUntil: DEFAULT_GOTO_WAIT_UNTIL, timeoutMs: DEFAULT_GOTO_TIMEOUT_MS },
            retryMaxAttempts: DEFAULT_RETRY_MAX_ATTEMPTS,
            stopAfterProcessedStreak: undefined,
        });
    });

    it("RETRY_MAX_ATTEMPTS を読む", () => {
        assert.equal(loadConfig({ RETRY_MAX_ATTEMPTS: "3" }).retryMaxAttempts, 3);
        assert.throws(() => loadConfig({ RETRY_MAX_ATTEMPTS: "0" }), /RETRY_MAX_ATTEMPTS/);
    });

    it("空文字は未設定として扱う", () => {
        const config = loadConfig({ PROXY_SERVER: "", PROXY_USERNAME: " ", IGNORE_HTTPS_ERRORS: "", GOTO_WAIT_UNTIL: "", GOTO_TIMEOUT_MS: "" });
        assert.equal(config.proxy, undefined);
        assert.equal(config.ignoreHTTPSErrors, false);
        assert.equal(config.goto.timeoutMs, DEFAULT_GOTO_TIMEOUT_MS);
    });

    it("PROXY_SERVER と認証情報を個別に渡せる", () => {
        const config = loadConfig({ PROXY_SERVER: "http://proxy.example:8080", PROXY_USERNAME: "user", PROXY_PASSWORD: "p@ss" });
        assert.deepEqual(config.proxy, { server: "http://proxy.example:8080", username: "user", password: "p@ss" });
    });

    it("PROXY_SERVER に含めた認証情報を分解する", () => {
        const config = loadConfig({ PROXY_SERVER: "http://user:p%40ss@proxy.example:8080" });
        assert.deepEqual(config.proxy, { server: "http://proxy.example:8080", username: "user", password: "p@ss" });
    });

    it("個別指定の認証情報を URL 内の認証情報より優先する", () => {
        const config = loadConfig({ PROXY_SERVER: "http://a:b@proxy.example:8080", PROXY_USERNAME: "user", PROXY_PASSWORD: "pass" });
        assert.deepEqual(config.proxy, { server: "http://proxy.example:8080", username: "user", password: "pass" });
    });

    it("PROXY_SERVER 無しで認証情報だけあるとエラー", () => {
        assert.throws(() => loadConfig({ PROXY_USERNAME: "user" }), /PROXY_SERVER/);
    });

    it("IGNORE_HTTPS_ERRORS を真偽値として読む", () => {
        assert.equal(loadConfig({ IGNORE_HTTPS_ERRORS: "true" }).ignoreHTTPSErrors, true);
        assert.equal(loadConfig({ IGNORE_HTTPS_ERRORS: "1" }).ignoreHTTPSErrors, true);
        assert.equal(loadConfig({ IGNORE_HTTPS_ERRORS: "false" }).ignoreHTTPSErrors, false);
        assert.throws(() => loadConfig({ IGNORE_HTTPS_ERRORS: "maybe" }), /IGNORE_HTTPS_ERRORS/);
    });

    it("STOP_AFTER_PROCESSED_STREAK を読む (未設定なら undefined = 全量スキャン)", () => {
        assert.equal(loadConfig({}).stopAfterProcessedStreak, undefined);
        assert.equal(loadConfig({ STOP_AFTER_PROCESSED_STREAK: "30" }).stopAfterProcessedStreak, 30);
        assert.throws(() => loadConfig({ STOP_AFTER_PROCESSED_STREAK: "0" }), /STOP_AFTER_PROCESSED_STREAK/);
        assert.throws(() => loadConfig({ STOP_AFTER_PROCESSED_STREAK: "abc" }), /STOP_AFTER_PROCESSED_STREAK/);
    });

    it("GOTO_WAIT_UNTIL / GOTO_TIMEOUT_MS を読む", () => {
        assert.deepEqual(loadConfig({ GOTO_WAIT_UNTIL: "load", GOTO_TIMEOUT_MS: "30000" }).goto, { waitUntil: "load", timeoutMs: 30000 });
        assert.throws(() => loadConfig({ GOTO_WAIT_UNTIL: "idle" }), /GOTO_WAIT_UNTIL/);
        assert.throws(() => loadConfig({ GOTO_TIMEOUT_MS: "-1" }), /GOTO_TIMEOUT_MS/);
        assert.throws(() => loadConfig({ GOTO_TIMEOUT_MS: "abc" }), /GOTO_TIMEOUT_MS/);
    });
});

describe("toProxyUrl", () => {
    it("認証情報を URL に埋め込む", () => {
        assert.equal(toProxyUrl({ server: "http://proxy.example:8080", username: "user", password: "p@ss" }), "http://user:p%40ss@proxy.example:8080");
    });

    it("スキーム無しの server は http とみなす", () => {
        assert.equal(toProxyUrl({ server: "proxy.example:8080" }), "http://proxy.example:8080");
    });
});
