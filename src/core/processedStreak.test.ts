import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createProcessedStreakTracker } from "./processedStreak.js";

describe("createProcessedStreakTracker", () => {
    it("閾値回数連続で処理済みに遭遇したら true を返す", () => {
        const tracker = createProcessedStreakTracker(3);
        assert.equal(tracker.recordProcessed(), false);
        assert.equal(tracker.recordProcessed(), false);
        assert.equal(tracker.recordProcessed(), true);
    });

    it("未処理に遭遇すると連続数がリセットされる", () => {
        const tracker = createProcessedStreakTracker(3);
        tracker.recordProcessed();
        tracker.recordProcessed();
        tracker.recordUnprocessed();
        assert.equal(tracker.streak, 0);
        assert.equal(tracker.recordProcessed(), false);
        assert.equal(tracker.recordProcessed(), false);
        assert.equal(tracker.recordProcessed(), true);
    });

    it("閾値が undefined なら何回連続しても打ち切らない", () => {
        const tracker = createProcessedStreakTracker(undefined);
        for (let i = 0; i < 100; i++) {
            assert.equal(tracker.recordProcessed(), false);
        }
        assert.equal(tracker.streak, 100);
    });
});
