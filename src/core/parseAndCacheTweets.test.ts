import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseAndCacheTweets } from "./parseAndCacheTweets.js";

import type { TweetDetail } from "./type.js";

const tweetEntry = (id: string, result: unknown) => ({
    entryId: `tweet-${id}`,
    content: { itemContent: { tweet_results: { result } } },
});

describe("parseAndCacheTweets", () => {
    it("Bookmarks のレスポンスからツイートをキャッシュする", () => {
        const cache = new Map<string, TweetDetail>();
        parseAndCacheTweets(
            {
                data: {
                    bookmark_timeline_v2: {
                        timeline: {
                            instructions: [{ type: "TimelineAddEntries", entries: [tweetEntry("1", { rest_id: "1", legacy: { full_text: "a" } }), { entryId: "cursor-bottom-1" }] }],
                        },
                    },
                },
            },
            cache,
        );
        assert.deepEqual([...cache.keys()], ["1"]);
        assert.equal(cache.get("1")?.legacy?.full_text, "a");
    });

    it("TweetWithVisibilityResults は内側の tweet をキャッシュする", () => {
        const cache = new Map<string, TweetDetail>();
        parseAndCacheTweets(
            {
                data: {
                    bookmark_timeline_v2: {
                        timeline: {
                            instructions: [
                                {
                                    type: "TimelineAddEntries",
                                    entries: [tweetEntry("2", { __typename: "TweetWithVisibilityResults", tweet: { rest_id: "2", legacy: { full_text: "inner" } } })],
                                },
                            ],
                        },
                    },
                },
            },
            cache,
        );
        assert.equal(cache.get("2")?.legacy?.full_text, "inner");
    });

    it("TweetDetail (ツイート詳細ページ) のレスポンスからもキャッシュする", () => {
        const cache = new Map<string, TweetDetail>();
        parseAndCacheTweets(
            {
                data: {
                    threaded_conversation_with_injections_v2: {
                        instructions: [{ type: "TimelineAddEntries", entries: [tweetEntry("3", { rest_id: "3", legacy: { full_text: "detail" } }), { entryId: "conversationthread-4" }] }],
                    },
                },
            },
            cache,
        );
        assert.deepEqual([...cache.keys()], ["3"]);
    });
});
