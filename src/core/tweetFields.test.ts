import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { getAuthor, getCreatedAt, getFullText } from "./tweetFields.js";

describe("getFullText", () => {
    it("長文ポストは note_tweet の全文を優先する", () => {
        const detail = {
            legacy: { created_at: "", full_text: "途中まで… https://t.co/xxx" },
            note_tweet: { note_tweet_results: { result: { text: "全文".repeat(300) } } },
        };
        assert.deepEqual(getFullText(detail), { text: "全文".repeat(300), source: "note_tweet" });
    });

    it("note_tweet が無ければ legacy.full_text を使う", () => {
        assert.deepEqual(getFullText({ legacy: { created_at: "", full_text: "短い" } }), { text: "短い", source: "legacy" });
    });

    it("どちらも無ければ undefined", () => {
        assert.equal(getFullText(undefined), undefined);
        assert.equal(getFullText({}), undefined);
    });
});

describe("getAuthor", () => {
    it("user.core (2025 年以降の形) から取る", () => {
        const detail = { core: { user_results: { result: { core: { screen_name: "jack", name: "jack dorsey" } } } } };
        assert.deepEqual(getAuthor(detail), { handle: "jack", name: "jack dorsey" });
    });

    it("user.legacy (以前の形) から取る", () => {
        const detail = { core: { user_results: { result: { legacy: { screen_name: "old", name: "Old Name" } } } } };
        assert.deepEqual(getAuthor(detail), { handle: "old", name: "Old Name" });
    });

    it("取れなければ undefined で落ちない", () => {
        assert.deepEqual(getAuthor(undefined), { handle: undefined, name: undefined });
        assert.deepEqual(getAuthor({ core: {} }), { handle: undefined, name: undefined });
    });
});

describe("getCreatedAt", () => {
    it("legacy.created_at を ISO 8601 にする", () => {
        assert.equal(getCreatedAt({ legacy: { created_at: "Wed Oct 10 20:19:24 +0000 2018", full_text: "" } }), "2018-10-10T20:19:24.000Z");
    });

    it("無い・解釈できない場合は undefined", () => {
        assert.equal(getCreatedAt(undefined), undefined);
        assert.equal(getCreatedAt({ legacy: { created_at: "not a date", full_text: "" } }), undefined);
    });
});
