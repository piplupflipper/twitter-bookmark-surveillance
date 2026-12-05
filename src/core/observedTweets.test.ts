import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { findUnaccountedTweetIds } from "./observedTweets.js";

describe("findUnaccountedTweetIds", () => {
    it("結果が確定した ID は返さない", () => {
        const result = findUnaccountedTweetIds({
            observed: ["1", "2", "3"],
            accounted: new Set(["1", "2", "3"]),
        });
        assert.deepEqual(result, []);
    });

    it("観測したのに結果が確定していない ID だけを返す", () => {
        const result = findUnaccountedTweetIds({
            observed: ["1", "2", "3", "4"],
            accounted: new Set(["2", "4"]),
        });
        assert.deepEqual(result, ["1", "3"]);
    });

    it("観測が空なら空を返す", () => {
        assert.deepEqual(findUnaccountedTweetIds({ observed: [], accounted: new Set(["1"]) }), []);
    });

    it("重複して観測した ID は1回だけ返す", () => {
        const result = findUnaccountedTweetIds({
            observed: ["1", "1", "2"],
            accounted: new Set(["2"]),
        });
        assert.deepEqual(result, ["1"]);
    });
});
